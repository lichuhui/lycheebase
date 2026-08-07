"""M1 auth integration tests (requires a reachable Postgres).

Exercises the tenant-provisioning signup flow end to end: user + account
(XX####) + membership creation, code increments, duplicate-email rejection,
and Argon2id login.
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
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield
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


@needs_db
@pytest.mark.asyncio
async def test_signup_creates_account_and_membership(clean_db, client):
    response = await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "alice@example.com", "password": "s3cret-Pass!"},
    )
    assert response.status_code == 200
    assert response.cookies  # JWT session cookie

    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        account = await conn.fetchrow(
            "SELECT a.code, a.name, m.role, m.is_default "
            'FROM "user" u '
            "JOIN user_account_membership m ON m.user_id = u.id "
            "JOIN account a ON a.id = m.account_id "
            "WHERE u.email = $1",
            "alice@example.com",
        )
        assert account["code"] == "AA0001"
        assert account["name"] == "alice's account"
        assert account["role"] == "admin"
        assert account["is_default"] is True
    finally:
        await conn.close()


@needs_db
@pytest.mark.asyncio
async def test_second_signup_increments_code(clean_db, client):
    for email in ("a@example.com", "b@example.com"):
        response = await client.post(
            "/internal/api/signup_controller/signup",
            json={"username": email, "password": "pw"},
        )
        assert response.status_code == 200

    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        codes = [
            row["code"]
            for row in await conn.fetch("SELECT code FROM account ORDER BY code")
        ]
        assert codes == ["AA0001", "AA0002"]
    finally:
        await conn.close()


@needs_db
@pytest.mark.asyncio
async def test_duplicate_email_rejected(clean_db, client):
    payload = {"username": "dup@example.com", "password": "pw"}
    assert (await client.post("/internal/api/signup_controller/signup", json=payload)).status_code == 200
    assert (await client.post("/internal/api/signup_controller/signup", json=payload)).status_code == 401


@needs_db
@pytest.mark.asyncio
async def test_login_argon2id_round_trip(clean_db, client):
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "login@example.com", "password": "s3cret-Pass!"},
    )
    ok = await client.post(
        "/internal/api/login_controller/login",
        json={"username": "login@example.com", "password": "s3cret-Pass!"},
    )
    bad = await client.post(
        "/internal/api/login_controller/login",
        json={"username": "login@example.com", "password": "wrong"},
    )
    assert ok.status_code == 200
    assert ok.cookies
    assert bad.status_code == 401
