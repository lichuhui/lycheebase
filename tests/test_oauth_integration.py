"""OAuth 2.0 login flow with a mocked provider (PRD M1).

The provider's token/userinfo endpoints are monkeypatched; the authorize
redirect is asserted from the login response. The callback must issue the
same JWT session cookie as password login (httpx keeps the cookie jar, so
the state cookie round-trips automatically).
"""

import json
import os
from urllib.parse import parse_qs, urlparse

import asyncpg
import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from iceaxe import select
from iceaxe.session import DBConnection

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.models import User, UserAccountMembership, UserIdentity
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

MOCK_PROVIDERS = {
    "mockid": {
        "client_id": "test-client",
        "client_secret": "test-secret",
        "authorize_url": "https://mock.example/authorize",
        "token_url": "https://mock.example/token",
        "userinfo_url": "https://mock.example/userinfo",
        "scope": "openid email profile",
    }
}


@pytest.fixture(autouse=True)
def _oauth_env():
    os.environ["OAUTH_PROVIDERS"] = json.dumps(MOCK_PROVIDERS)
    yield
    os.environ.pop("OAUTH_PROVIDERS", None)


@pytest.fixture()
async def clean_db():
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        await conn.execute("DELETE FROM user_identity")
        await conn.execute("DELETE FROM group_membership")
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


async def _complete_oauth_flow(client, monkeypatch, userinfo: dict):
    """login -> capture state from Location -> callback (cookie jar round-trips state)."""
    from lycheebase.controllers import oauth as oauth_ctl

    async def _mock_exchange(*args, **kwargs):
        return "mock-token"

    async def _mock_userinfo(*args, **kwargs):
        return userinfo

    monkeypatch.setattr(oauth_ctl, "exchange_code", _mock_exchange)
    monkeypatch.setattr(oauth_ctl, "fetch_userinfo", _mock_userinfo)

    login = await client.get("/auth/oauth/mockid/login")
    assert login.status_code == 302
    location = urlparse(login.headers["location"])
    assert location.path == "/authorize"
    state = parse_qs(location.query)["state"][0]

    return await client.get(
        "/auth/oauth/mockid/callback?code=mock-code&state=" + state
    )


@needs_db
async def test_oauth_first_login_provisions_user_and_session(clean_db, client, monkeypatch):
    userinfo = {"sub": "provider-1", "email": "oauth-user@example.com", "name": "OA"}
    response = await _complete_oauth_flow(client, monkeypatch, userinfo)

    # Callback lands on the dashboard with the JWT session cookie set.
    assert response.status_code == 307
    assert response.headers["location"].endswith("/dashboard")
    assert client.cookies.get("access_key")

    # User + identity + account membership were provisioned.
    db = DBConnection(clean_db)
    users = await db.exec(select(User).where(User.email == "oauth-user@example.com"))
    assert len(users) == 1
    identities = await db.exec(
        select(UserIdentity).where(
            UserIdentity.provider == "mockid",
            UserIdentity.provider_user_id == "provider-1",
        )
    )
    assert len(identities) == 1
    memberships = await db.exec(
        select(UserAccountMembership).where(UserAccountMembership.user_id == users[0].id)
    )
    assert len(memberships) == 1

    # The session cookie works against a protected endpoint.
    authed = await client.post("/api/v1/system/status", json={})
    assert authed.status_code == 200


@needs_db
async def test_oauth_login_links_existing_email(clean_db, client, monkeypatch):
    """A user who already has a password account is linked, not duplicated."""
    from lycheebase.services.passwords import hash_password
    from lycheebase.services.tenant import provision_account_for_signup

    db = DBConnection(clean_db)
    existing = User(
        email="existing@example.com",
        hashed_password=hash_password("pw"),
        is_verified=True,
    )
    await db.insert([existing])
    await provision_account_for_signup(db, existing.email)

    userinfo = {"sub": "provider-2", "email": "existing@example.com"}
    response = await _complete_oauth_flow(client, monkeypatch, userinfo)
    assert response.status_code == 307

    users = await db.exec(select(User).where(User.email == "existing@example.com"))
    assert len(users) == 1  # still one user
    identities = await db.exec(
        select(UserIdentity).where(UserIdentity.provider_user_id == "provider-2")
    )
    assert len(identities) == 1
    assert identities[0].user_id == existing.id


@needs_db
async def test_oauth_callback_rejects_bad_state(client):
    response = await client.get(
        "/auth/oauth/mockid/callback?code=x&state=wrong"
    )
    assert response.status_code == 400


@needs_db
async def test_oauth_unknown_provider_404(client):
    response = await client.get("/auth/oauth/nosuch/login")
    assert response.status_code == 404


@needs_db
async def test_github_template_resolves_private_email(clean_db, client, monkeypatch):
    """GitHub /user omits email; /user/emails supplies the primary verified one."""
    import lycheebase.services.oauth as oauth_svc
    from lycheebase.services.oauth import fetch_userinfo

    os.environ["OAUTH_PROVIDERS"] = json.dumps({"github": {"client_id": "c", "client_secret": "s"}})

    calls = {"emails": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/user":
            return httpx.Response(200, json={"id": 42, "login": "octocat"})
        if request.url.path == "/user/emails":
            calls["emails"] += 1
            return httpx.Response(
                200,
                json=[
                    {"email": "noreply@github.com", "primary": False, "verified": False},
                    {"email": "octo@example.com", "primary": True, "verified": True},
                ],
            )
        return httpx.Response(404)

    provider = oauth_svc.get_provider("github")
    info = await fetch_userinfo(provider, "tok", transport=httpx.MockTransport(handler))

    assert info["email"] == "octo@example.com"
    assert calls["emails"] == 1

    # Template applied: endpoints + scope come from the built-in defaults.
    assert provider["userinfo_url"] == "https://api.github.com/user"
    assert "user:email" in provider["scope"]
    assert provider["email_url"] == "https://api.github.com/user/emails"


@needs_db
async def test_google_template_scope_defaults(clean_db, client):
    import lycheebase.services.oauth as oauth_svc

    os.environ["OAUTH_PROVIDERS"] = json.dumps({"google": {"client_id": "c", "client_secret": "s"}})
    provider = oauth_svc.get_provider("google")
    assert provider["authorize_url"].startswith("https://accounts.google.com")
    assert provider["scope"] == "openid email profile"


@needs_db
async def test_github_form_encoded_token_response(clean_db, client):
    """GitHub's token endpoint returns form-encoded; exchange_code must parse it."""
    import lycheebase.services.oauth as oauth_svc
    from lycheebase.services.oauth import exchange_code

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            text="access_token=gho_form_encoded_123&scope=user%3Aemail&token_type=bearer",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    provider = {"token_url": "https://github.com/login/oauth/access_token",
                "client_id": "c", "client_secret": "s"}
    token = await exchange_code(
        provider, "code-1", "http://test/cb",
        transport=httpx.MockTransport(handler),
    )
    assert token == "gho_form_encoded_123"
