"""OAuth 2.0 full authorization-code flow over real HTTP (protocol-level
integration with a live mock provider).

The mock provider is a real uvicorn server with authorize/token/userinfo
endpoints; LycheeBase's services hit it over actual HTTP (no monkeypatching
of exchange_code/fetch_userinfo), exercising the same code paths a real
Google/GitHub/Okta would. Only the provider *endpoints* are mocked — the
protocol round trip is real.
"""

import asyncio
import json
import os
from urllib.parse import parse_qs, urlencode, urlparse

import asyncpg
import pytest
import uvicorn
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config

pytestmark = pytest.mark.integration

CODE_STORE = {"code": None, "state": None}


def _db_reachable() -> bool:
    try:
        asyncio.run(asyncpg.connect(dsn_from_config(get_config()), timeout=2))
        return True
    except Exception:
        return False


needs_db = pytest.mark.skipif(not _db_reachable(), reason="Postgres not reachable")


@pytest.fixture()
async def clean_db():
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        await conn.execute("DELETE FROM user_identity")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield conn
    finally:
        await conn.close()


@pytest.fixture()
async def mock_provider():
    """Real OAuth provider endpoints (authorize/token/userinfo)."""
    from fastapi import FastAPI, Form, Header
    from fastapi.responses import RedirectResponse

    provider_app = FastAPI()

    @provider_app.get("/authorize")
    async def authorize(client_id: str, redirect_uri: str, state: str, scope: str):
        CODE_STORE["state"] = state
        CODE_STORE["code"] = "real-auth-code-123"
        params = urlencode({"code": CODE_STORE["code"], "state": state})
        return RedirectResponse(url=f"{redirect_uri}?{params}", status_code=302)

    @provider_app.post("/token")
    async def token(
        grant_type: str = Form(),
        code: str = Form(),
        redirect_uri: str = Form(),
        client_id: str = Form(),
    ):
        assert grant_type == "authorization_code"
        assert code == CODE_STORE["code"]
        return {"access_token": "real-access-token", "token_type": "Bearer", "expires_in": 3600}

    @provider_app.get("/userinfo")
    async def userinfo(authorization: str = Header(default="")):
        assert authorization == "Bearer real-access-token"
        return {"sub": "real-subject-1", "email": "realtime-oauth@example.com", "name": "Real O"}

    server = uvicorn.Server(uvicorn.Config(provider_app, host="127.0.0.1", port=0, log_level="warning"))
    task = asyncio.create_task(server.serve())
    for _ in range(50):
        if server.started:
            break
        await asyncio.sleep(0.1)
    port = server.servers[0].sockets[0].getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    os.environ["OAUTH_PROVIDERS"] = json.dumps(
        {
            "mockid": {
                "client_id": "real-client",
                "client_secret": "real-secret",
                "authorize_url": f"{base}/authorize",
                "token_url": f"{base}/token",
                "userinfo_url": f"{base}/userinfo",
                "scope": "openid email profile",
            }
        }
    )
    try:
        yield base
    finally:
        server.should_exit = True
        await task
        os.environ.pop("OAUTH_PROVIDERS", None)


@pytest.fixture()
async def client():
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    ) as c:
        yield c


@needs_db
async def test_oauth_full_flow_over_http(clean_db, client, mock_provider):
    """authorize redirect -> code exchange -> userinfo -> user + session, all real HTTP."""
    # 1) login endpoint redirects to the provider's authorize page
    login = await client.get("/auth/oauth/mockid/login")
    assert login.status_code == 302
    location = urlparse(login.headers["location"])
    assert location.path == "/authorize"
    query = parse_qs(location.query)
    assert query["client_id"] == ["real-client"]
    assert "state" in query

    # 2) hit the provider's authorize endpoint for real (separate real-HTTP
    #    client — the ASGITransport one only serves the LycheeBase app); it
    #    302s back to the callback with a code like a browser would
    async with AsyncClient() as real_client:
        authz = await real_client.get(login.headers["location"])
    assert authz.status_code == 302
    callback_url = authz.headers["location"]
    callback_query = parse_qs(urlparse(callback_url).query)
    assert callback_query["code"] == ["real-auth-code-123"]

    # 3) follow the callback — LycheeBase exchanges the code at the real
    #    token endpoint and fetches userinfo over HTTP
    response = await client.get(callback_url)
    assert response.status_code == 307
    assert response.headers["location"].endswith("/dashboard")
    assert client.cookies.get("access_key")

    # 4) user + identity + account provisioned, session works
    users = await clean_db.fetchrow('SELECT id FROM "user" WHERE email = $1', "realtime-oauth@example.com")
    assert users is not None
    identity = await clean_db.fetchrow(
        "SELECT user_id FROM user_identity WHERE provider = $1 AND provider_user_id = $2",
        "mockid",
        "real-subject-1",
    )
    assert identity is not None and identity["user_id"] == users["id"]

    authed = await client.post("/api/v1/system/status", json={})
    assert authed.status_code == 200


@needs_db
async def test_oauth_login_links_existing_user(clean_db, client, mock_provider):
    """A second login with the same provider identity reuses the user."""

    async def _login_once() -> None:
        login = await client.get("/auth/oauth/mockid/login")
        assert login.status_code == 302
        async with AsyncClient() as real_client:
            authz = await real_client.get(login.headers["location"])
        callback = await client.get(authz.headers["location"])
        assert callback.status_code == 307

    await _login_once()
    await _login_once()

    row = await clean_db.fetchrow(
        'SELECT count(*)::int AS n FROM "user" WHERE email = $1',
        "realtime-oauth@example.com",
    )
    assert row["n"] == 1  # no duplicate user
    identities = await clean_db.fetchrow("SELECT count(*)::int AS n FROM user_identity")
    assert identities["n"] == 1  # no duplicate identity
