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


@pytest.mark.asyncio
async def test_console_pages_render():
    if not _SERVER_MARKER.exists():
        pytest.skip("view _server bundles not generated (run the dev server first)")
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        for path in ("/", "/dashboard", "/collections", "/records", "/audit", "/groups", "/users", "/roles", "/macros", "/migrations", "/accounts", "/api_keys", "/analytics", "/workflows", "/email_templates", "/configuration", "/workers", "/automation"):
            response = await client.get(path)
            # "/" is a 307 to /dashboard since the M0 landing was removed
            expected = 307 if path == "/" else 200
            assert response.status_code == expected, path
            if response.status_code == 200:
                assert "text/html" in response.headers.get("content-type", "")
