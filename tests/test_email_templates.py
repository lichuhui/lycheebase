"""Email templates CRUD via the headless API (snackbase parity: router domain).

Exercises create/list/get/update/delete/preview against an account-scoped
template, plus account isolation (another account cannot read ours).
"""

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
        await conn.execute("DELETE FROM email_template")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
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


async def _signup(client: AsyncClient, email: str) -> None:
    response = await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": email, "password": "s3cret-Pass!"},
    )
    assert response.status_code == 200, response.text


@needs_db
async def test_email_template_crud_round_trip(clean_db, client):
    await _signup(client, "templates@example.com")

    created = await client.post(
        "/api/v1/email_templates/create",
        json={"name": "welcome", "subject": "Hello {{name}}", "body": "Welcome {{name}}!"},
    )
    assert created.status_code == 200, created.text
    tid = created.json()["id"]

    listing = await client.post("/api/v1/email_templates/list", json={})
    assert listing.status_code == 200
    assert [t["name"] for t in listing.json()["templates"]] == ["welcome"]

    fetched = await client.post(
        "/api/v1/email_templates/get", json={"id": tid}
    )
    assert fetched.status_code == 200
    assert fetched.json()["template"]["subject"] == "Hello {{name}}"

    preview = await client.post(
        "/api/v1/email_templates/preview", json={"id": tid}
    )
    assert preview.status_code == 200
    assert preview.json()["body"] == "Welcome {{name}}!"

    updated = await client.post(
        "/api/v1/email_templates/update",
        json={"template_id": tid, "subject": "Hi there"},
    )
    assert updated.status_code == 200
    fetched = await client.post(
        "/api/v1/email_templates/get", json={"id": tid}
    )
    assert fetched.json()["template"]["subject"] == "Hi there"

    deleted = await client.post(
        "/api/v1/email_templates/delete", json={"template_id": tid}
    )
    assert deleted.status_code == 200
    fetched = await client.post(
        "/api/v1/email_templates/get", json={"id": tid}
    )
    assert fetched.status_code == 404


@needs_db
async def test_email_template_account_isolation(clean_db, client):
    await _signup(client, "owner@example.com")
    created = await client.post(
        "/api/v1/email_templates/create",
        json={"name": "private", "subject": "S", "body": "B"},
    )
    assert created.status_code == 200
    tid = created.json()["id"]

    # second account cannot read the first account's template
    await _signup(client, "other@example.com")
    fetched = await client.post(
        "/api/v1/email_templates/get", json={"id": tid}
    )
    assert fetched.status_code == 404
    deleted = await client.post(
        "/api/v1/email_templates/delete", json={"template_id": tid}
    )
    assert deleted.status_code == 404


@needs_db
async def test_email_template_requires_auth(clean_db, client):
    response = await client.post("/api/v1/email_templates/list", json={})
    assert response.status_code == 401
