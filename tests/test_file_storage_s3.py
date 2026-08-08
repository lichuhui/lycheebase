"""M8 S3 provider integration against a real MinIO server.

Requires MinIO at S3_ENDPOINT_URL (default http://localhost:9000) with
credentials minioadmin/minioadmin and bucket lycheebase-files. Uploads must
land as objects keyed {account_id}/{file_id} with the DB row carrying
metadata only; download/delete round-trip through the backend.
"""

import os

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config

pytestmark = pytest.mark.integration

MINIO_ENDPOINT = os.environ.get("S3_ENDPOINT_URL", "http://localhost:9000")
BUCKET = os.environ.get("S3_BUCKET", "lycheebase-files")


def _s3_ready() -> bool:
    try:
        import boto3

        client = boto3.client(
            "s3", endpoint_url=MINIO_ENDPOINT,
            aws_access_key_id="minioadmin", aws_secret_access_key="minioadmin",
        )
        return BUCKET in [b["Name"] for b in client.list_buckets()["Buckets"]]
    except Exception:
        return False


needs_s3 = pytest.mark.skipif(not _s3_ready(), reason="MinIO not reachable")

pytestmark = [pytest.mark.integration, needs_s3]


@pytest.fixture()
async def clean_db():
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        await conn.execute("DELETE FROM file")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield conn
    finally:
        await conn.close()


@pytest.fixture()
async def client(monkeypatch):
    monkeypatch.setenv("STORAGE_PROVIDER", "s3")
    monkeypatch.setenv("S3_ENDPOINT_URL", MINIO_ENDPOINT)
    monkeypatch.setenv("S3_BUCKET", BUCKET)
    monkeypatch.setenv("S3_ACCESS_KEY_ID", "minioadmin")
    monkeypatch.setenv("S3_SECRET_ACCESS_KEY", "minioadmin")
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as c:
        yield c


async def _signup_and_login(client: AsyncClient) -> None:
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "s3@example.com", "password": "pw"},
    )
    await client.post(
        "/internal/api/login_controller/login",
        json={"username": "s3@example.com", "password": "pw"},
    )


async def test_s3_upload_download_delete_round_trip(clean_db, client):
    await _signup_and_login(client)
    content = b"\x00\x01\x02s3-binary\xff"
    upload = await client.post(
        "/api/v1/files/upload",
        files={"file": ("blob.bin", content, "application/octet-stream")},
    )
    assert upload.status_code == 200, upload.text
    file_id = upload.json()["id"]

    # metadata in DB, binary NOT in the bytea column
    row = await clean_db.fetchrow(
        "SELECT account_id, data FROM file WHERE id = $1", file_id
    )
    assert row["data"] is None
    account_id = row["account_id"]

    # object exists in MinIO at {account_id}/{file_id}
    import boto3

    s3 = boto3.client(
        "s3", endpoint_url=MINIO_ENDPOINT,
        aws_access_key_id="minioadmin", aws_secret_access_key="minioadmin",
    )
    obj = s3.get_object(Bucket=BUCKET, Key=f"{account_id}/{file_id}")
    assert obj["Body"].read() == content

    # download round-trips through the S3 backend
    download = await client.post(f"/api/v1/files/{file_id}/download")
    assert download.status_code == 200
    assert download.content == content
    assert 'filename="blob.bin"' in download.headers["content-disposition"]

    # delete removes the DB row and the MinIO object
    deleted = await client.post("/api/v1/files/delete", json={"id": file_id})
    assert deleted.status_code == 200
    try:
        s3.head_object(Bucket=BUCKET, Key=f"{account_id}/{file_id}")
        assert False, "object still present after delete"
    except Exception:
        pass  # 404 expected
