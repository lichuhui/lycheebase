"""M8 file storage providers: db (bytea) vs local disk round trips.

Upload/download/delete must work identically across providers; the local
provider must persist the binary outside Postgres (data column NULL) and
clean it up on delete.
"""

import os
from pathlib import Path

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config

pytestmark = pytest.mark.integration


def _db_reachable() -> bool:
    try:
        import asyncio

        asyncio.run(asyncpg.connect(dsn_from_config(get_config()), timeout=2))
        return True
    except Exception:
        return False


needs_db = pytest.mark.skipif(not _db_reachable(), reason="Postgres not reachable")


@pytest.fixture()
async def clean_db():
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        await conn.execute("DELETE FROM file")
        yield conn
    finally:
        await conn.close()


@pytest.fixture()
async def client():
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as c:
        yield c


async def _signup_and_login(client) -> None:
    import uuid

    email = f"files-{uuid.uuid4().hex[:8]}@example.com"
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": email, "password": "pw"},
    )
    await client.post(
        "/internal/api/login_controller/login",
        json={"username": "files@example.com", "password": "pw"},
    )


async def _upload(client, name: str = "hello.txt", content: bytes = b"hello") -> str:
    response = await client.post(
        "/api/v1/files/upload",
        files={"file": (name, content, "text/plain")},
    )
    assert response.status_code == 200, response.text
    return response.json()["id"]


@needs_db
async def test_db_provider_round_trip(clean_db, client):
    await _signup_and_login(client)
    file_id = await _upload(client)

    row = await clean_db.fetchrow(
        "SELECT data FROM file WHERE id = $1", file_id
    )
    assert row["data"] == b"hello"  # binary in the bytea column

    download = await client.post(f"/api/v1/files/{file_id}/download")
    assert download.status_code == 200
    assert download.content == b"hello"
    assert 'filename="hello.txt"' in download.headers["content-disposition"]


@needs_db
async def test_local_provider_round_trip(clean_db, client, tmp_path, monkeypatch):
    monkeypatch.setenv("STORAGE_PROVIDER", "local")
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path))
    await _signup_and_login(client)

    file_id = await _upload(client, name="blob.bin", content=b"\x00\x01binary")

    # Binary is NOT in the db column; it lives under {dir}/{account}/{file_id}.
    row = await clean_db.fetchrow(
        "SELECT account_id, data FROM file WHERE id = $1", file_id
    )
    assert row["data"] is None
    blob_path = tmp_path / row["account_id"] / file_id
    assert blob_path.exists()
    assert blob_path.read_bytes() == b"\x00\x01binary"

    download = await client.post(f"/api/v1/files/{file_id}/download")
    assert download.status_code == 200
    assert download.content == b"\x00\x01binary"

    # Delete removes both the DB row and the blob.
    deleted = await client.post("/api/v1/files/delete", json={"id": file_id})
    assert deleted.status_code == 200
    assert not blob_path.exists()


@needs_db
async def test_local_provider_missing_blob_404(clean_db, client, tmp_path, monkeypatch):
    monkeypatch.setenv("STORAGE_PROVIDER", "local")
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path))
    await _signup_and_login(client)

    file_id = await _upload(client)
    row = await clean_db.fetchrow(
        "SELECT account_id FROM file WHERE id = $1", file_id
    )
    # Simulate backend loss: db row present, blob gone.
    await clean_db.execute("UPDATE file SET data = NULL WHERE id = $1", file_id)
    import shutil

    shutil.rmtree(tmp_path / row["account_id"], ignore_errors=True)

    download = await client.post(f"/api/v1/files/{file_id}/download")
    assert download.status_code == 404
