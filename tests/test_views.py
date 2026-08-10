"""View SSR smoke tests (M5 console pages).

Requires the Mountaineer-generated ``_server`` bundles (produced by the dev
server's ``_prepare_frontend``); skipped when absent (bare checkout).
"""

from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app

pytestmark = pytest.mark.integration

_SERVER_MARKER = Path(__file__).resolve().parents[1] / "lycheebase" / "views" / "_server"

_CONSOLE_PAGES = (
    "/dashboard",
    "/collections",
    "/records",
    "/audit",
    "/groups",
    "/users",
    "/roles",
    "/macros",
    "/migrations",
    "/accounts",
    "/api_keys",
    "/analytics",
    "/workflows",
    "/email_templates",
    "/configuration",
    "/workers",
    "/automation",
)


@pytest.mark.asyncio
async def test_guests_redirect_to_login():
    """Unauthenticated console pages must bounce to /auth/login (307)."""
    if not _SERVER_MARKER.exists():
        pytest.skip("view _server bundles not generated (run the dev server first)")
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        for path in _CONSOLE_PAGES:
            response = await client.get(path, headers={"accept": "text/html"})
            assert response.status_code == 307, path
            assert response.headers["location"] == "/auth/login", path
        # auth flow + BaaS API are never redirected
        login_page = await client.get("/auth/login")
        assert login_page.status_code == 200
        api = await client.get("/api/v1/collections")
        assert api.status_code in (401, 403, 404)


@pytest.mark.asyncio
async def test_console_pages_render():
    if not _SERVER_MARKER.exists():
        pytest.skip("view _server bundles not generated (run the dev server first)")
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        # Self-signed session cookie (same secret/alg as mountaineer_auth) —
        # the real login action needs a Postgres with seeded users, which the
        # test host may not have; the middleware only validates the JWT.
        from datetime import datetime, timedelta, timezone
        from jose import jwt
        from lycheebase.config import get_config

        token = jwt.encode(
            {
                "user_id": "01KZK74XENEHMAMW8MJWBPV330",
                "exp": datetime.now(timezone.utc) + timedelta(hours=1),
            },
            get_config().API_SECRET_KEY,
            algorithm="HS256",
        )
        client.cookies.set("access_key", "Bearer " + token)
        for path in ("/",) + _CONSOLE_PAGES:
            response = await client.get(path, headers={"accept": "text/html"})
            # "/" is a 307 to /dashboard; the rest must render
            expected = 307 if path == "/" else 200
            assert response.status_code == expected, path
            if response.status_code == 200:
                assert "text/html" in response.headers.get("content-type", "")
