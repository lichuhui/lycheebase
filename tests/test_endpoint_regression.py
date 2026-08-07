"""M6 endpoint regression sweep (PRD M6: 全量回归).

Every /api/v1 endpoint is hit without authentication; the response must be a
4xx/2xx with a JSON body (never a 500). Auth-required endpoints return 401,
public dispatch returns 200/404 — the sweep guards against crashes and route
regressions, not semantics (covered by targeted tests).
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


def _api_paths(app) -> set[str]:
    def walk(routes):
        for route in routes:
            if type(route).__name__ == "_IncludedRouter":
                yield from walk(route.original_router.routes)
            elif hasattr(route, "path"):
                yield route

    return {
        getattr(r, "path", "")
        for r in walk(app.routes)
        if getattr(r, "path", "").startswith("/api/v1")
    }


def _sample_body(path: str) -> dict:
    """A minimal JSON body for POST endpoints (path params substituted)."""
    body: dict = {}
    if "records" in path:
        body = {"data": {}}
    if path.endswith("/rules/update"):
        body = {"list_rule": None}
    if "/members/" in path:
        body = {"user_ids": []}
    if "schedules" in path and path.endswith("/create"):
        body = {"workflow": "X", "schedule_name": "x", "schedule": "0 0 * * *"}
    if "email_templates" in path and path.endswith("/update"):
        body = {"template_id": "x"}
    return body


@needs_db
@pytest.mark.asyncio
async def test_all_api_endpoints_respond_without_crash():
    """Anonymous sweep: every /api/v1 endpoint returns a sane status."""
    app = create_app().app
    paths = _api_paths(app)
    assert len(paths) >= 60, len(paths)

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        for path in sorted(paths):
            if path == "/api/v1/stream":
                continue  # infinite SSE stream would hang the sweep
            url = path
            # substitute path params with plausible values
            url = url.replace("{collection_id}", "0" * 26)
            url = url.replace("{record_id}", "0" * 26)
            url = url.replace("{group_id}", "0" * 26)
            url = url.replace("{slug}", "nosuchslug")
            url = url.replace("{file_id}", "0" * 26)
            url = url.replace("{name}", "NoSuchWorkflow")
            response = await client.post(url, json=_sample_body(path))
            assert response.status_code < 500, f"{path} -> {response.status_code}"
            # responses should be JSON (FastAPI shape) or SSE text
            content_type = response.headers.get("content-type", "")
            assert (
                "application/json" in content_type or "text/event-stream" in content_type
            ), f"{path} -> {content_type}"
