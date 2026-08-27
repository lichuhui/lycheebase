"""M5 API tests: account memberships, API keys, roles (requires Postgres)."""

import asyncio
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
        tables = [
            row["table_name"]
            for row in await conn.fetch(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'public' AND table_name LIKE 'col\_%'"
            )
        ]
        for table in tables:
            await conn.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')
        await conn.execute("DELETE FROM api_key")
        await conn.execute("DELETE FROM collection_field")
        await conn.execute("DELETE FROM collection")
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
        transport=ASGITransport(app=app), base_url="http://test"
    ) as c:
        yield c


@needs_db
@pytest.mark.asyncio
async def test_accounts_and_api_keys(clean_db, client):
    response = await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "multi@example.com", "password": "pw"},
    )
    assert response.status_code == 200

    # account membership visible
    response = await client.post("/api/v1/accounts/list", json={})
    assert response.status_code == 200, response.text
    accounts = response.json()["accounts"]
    assert len(accounts) == 1
    assert accounts[0]["is_default"] is True
    assert accounts[0]["role"] == "admin"
    assert accounts[0]["code"].startswith("AA")

    # API key issued once with lb_sk_ prefix, list shows hash-only metadata
    response = await client.post(
        "/api/v1/api_keys/create", json={"name": "ci", "scopes": ["records:read"], "category": "general", "display_name": "ci"}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["key"].startswith("lb_sk_")

    response = await client.post("/api/v1/api_keys/list", json={})
    keys = response.json()["api_keys"]
    assert len(keys) == 1
    assert keys[0]["name"] == "ci"
    assert "key_hash" not in keys[0]

    # revoke
    response = await client.post(
        "/api/v1/api_keys/revoke", json={"key_id": keys[0]["id"]}
    )
    assert response.status_code == 200
    response = await client.post("/api/v1/api_keys/list", json={})
    assert response.json()["api_keys"][0]["is_revoked"] is True

    # roles: create + list + update permissions + delete
    response = await client.post(
        "/api/v1/roles/create", json={"name": "editor", "permissions": ["records:write"], "category": "general", "display_name": "editor"}
    )
    assert response.status_code == 200, response.text
    role_id = response.json()["id"]
    response = await client.post("/api/v1/roles/list", json={})
    roles = response.json()["roles"]
    assert any(r["id"] == role_id for r in roles)
    response = await client.post(
        "/api/v1/roles/update",
        json={"role_id": role_id, "permissions": ["records:read", "records:write"]},
    )
    assert response.status_code == 200
    response = await client.post("/api/v1/roles/list", json={})
    role = next(r for r in response.json()["roles"] if r["id"] == role_id)
    assert sorted(role["permissions"]) == ["records:read", "records:write"]
    response = await client.post(
        "/api/v1/roles/delete", json={"role_id": role_id}
    )
    assert response.status_code == 200


@needs_db
@pytest.mark.asyncio
async def test_api_key_reads_without_jwt(clean_db, client):
    """Machine client: API key grants account-scoped reads with no session."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "machine@example.com", "password": "pw"},
    )
    response = await client.post(
        "/api/v1/collections/create",
        json={"name": "telemetry", "category": "general", "fields": [{"name": "value", "type": "number"}], "display_name": "telemetry"},
    )
    collection = response.json()
    await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"value": 42}},
    )
    key = (
        await client.post("/api/v1/api_keys/create", json={"name": "sensor", "category": "general", "display_name": "sensor"})
    ).json()["key"]

    # anonymous client with only the API key (no JWT cookie)
    anon = AsyncClient(
        transport=ASGITransport(app=create_app().app), base_url="http://test"
    )
    async with anon:
        headers = {"Authorization": f"Bearer {key}"}
        response = await anon.post(
            "/api/v1/collections/list", json={}, headers=headers
        )
        assert response.status_code == 200, response.text
        assert response.json()["collections"][0]["name"] == "telemetry"
        response = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/list",
            json={},
            headers=headers,
        )
        assert response.json()["records"][0]["value"] == 42
        # aggregate + get work too
        response = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/aggregate",
            json={"aggregates": [{"op": "count", "field": "*", "alias": "n"}]},
            headers=headers,
        )
        assert response.json()["rows"][0]["n"] == 1
        # revoked key rejected (list/revoke need the JWT admin session)
        key_id = (
            await client.post("/api/v1/api_keys/list", json={})
        ).json()["api_keys"][0]["id"]
        await client.post("/api/v1/api_keys/revoke", json={"key_id": key_id})
        response = await anon.post(
            "/api/v1/collections/list", json={}, headers=headers
        )
        assert response.status_code == 401
        # garbage key rejected
        response = await anon.post(
            "/api/v1/collections/list",
            json={},
            headers={"Authorization": "Bearer lb_sk_bogus"},
        )
        assert response.status_code == 401


@needs_db
@pytest.mark.asyncio
async def test_security_headers_and_rate_limit(clean_db, client):
    """Security response headers present; rate limit returns 429."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "headers@example.com", "password": "pw"},
    )
    response = await client.post("/api/v1/collections/list", json={})
    assert response.headers.get("x-content-type-options") == "nosniff"
    assert response.headers.get("strict-transport-security")
    assert response.headers.get("content-security-policy")
    assert response.headers.get("permissions-policy")

    # rate limit: 300/min per IP; hammer the API key auth rejection path
    import os
    from lycheebase.services.middleware import RATE_LIMIT, _hits

    import time as _time

    _hits.clear()
    _hits["127.0.0.1"] = __import__("collections").deque(
        [_time.monotonic()] * RATE_LIMIT
    )
    os.environ["ENVIRONMENT"] = "production"  # rate limit only enforced in prod
    try:
        response = await client.post("/api/v1/collections/list", json={})
        assert response.status_code == 429
    finally:
        os.environ.pop("ENVIRONMENT", None)
    _hits.clear()


@needs_db
@pytest.mark.asyncio
async def test_file_upload_download(clean_db, client):
    """Multipart upload stores bytes; download returns them."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "files@example.com", "password": "pw"},
    )
    payload = b"lycheebase file content"
    response = await client.post(
        "/api/v1/files/upload",
        files={"file": ("readme.txt", payload, "text/plain")},
    )
    assert response.status_code == 200, response.text
    file_id = response.json()["id"]
    assert response.json()["size"] == len(payload)

    response = await client.post("/api/v1/files/list", json={})
    files = response.json()["files"]
    assert len(files) == 1
    assert files[0]["name"] == "readme.txt"
    assert "data" not in files[0]

    response = await client.post(f"/api/v1/files/{file_id}/download", json={})
    assert response.status_code == 200
    assert response.content == payload
    assert "attachment" in response.headers.get("content-disposition", "")


@needs_db
@pytest.mark.asyncio
async def test_api_endpoint_registry(clean_db, client):
    """Every /api/v1 endpoint is registered (BaaS API surface guard)."""
    from lycheebase.app import create_app as _create_app

    app = _create_app().app

    def walk(routes):
        for route in routes:
            if type(route).__name__ == "_IncludedRouter":
                yield from walk(route.original_router.routes)
            elif hasattr(route, "path"):
                yield route

    paths = {
        getattr(r, "path", "")
        for r in walk(app.routes)
        if getattr(r, "path", "").startswith("/api/v1")
    }
    assert len(paths) >= 60, len(paths)
    for required in (
        "/api/v1/collections/create",
        "/api/v1/collections/{collection_id}/records/list",
        "/api/v1/collections/{collection_id}/records/aggregate",
        "/api/v1/audit/list",
        "/api/v1/hooks/create",
        "/api/v1/webhooks/create",
        "/api/v1/schedules/create",
        "/api/v1/custom_endpoints/{slug}/dispatch",
        "/api/v1/api_keys/create",
        "/api/v1/files/upload",
        "/api/v1/groups/create",
        "/api/v1/roles/create",
        "/api/v1/macros/create",
        "/api/v1/email_templates/create",
        "/api/v1/migrations/list",
        "/api/v1/accounts/list",
    ):
        assert required in paths, required


@needs_db
@pytest.mark.asyncio
async def test_realtime_event_bus(clean_db, client):
    """Record mutations publish typed events; subscribers receive <1s (M7)."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "realtime@example.com", "password": "pw"},
    )
    collection = (
        await client.post(
            "/api/v1/collections/create",
            json={"name": "ticks", "fields": [{"name": "value", "type": "number"}], "category": "general", "display_name": "ticks"},
        )
    ).json()

    from lycheebase.services.events import sse_format, subscribe, unsubscribe

    queue = subscribe()
    try:
        created = (
            await client.post(
                f"/api/v1/collections/{collection['id']}/records/create",
                json={"data": {"value": 1}},
            )
        ).json()
        event = await asyncio.wait_for(queue.get(), timeout=1.0)
        assert event["event"] == "create"
        assert event["collection"] == "ticks"
        assert event["record_id"] == created["id"]
        assert "data: " in sse_format(event)  # serializable as SSE
    finally:
        unsubscribe(queue)


@needs_db
@pytest.mark.asyncio
async def test_api_key_writes(clean_db, client):
    """API key can write records (create/update/delete) without a JWT session."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "writer@example.com", "password": "pw"},
    )
    collection = (
        await client.post(
            "/api/v1/collections/create",
            json={"name": "writes", "fields": [{"name": "v", "type": "text"}], "category": "general", "display_name": "writes"},
        )
    ).json()
    key = (
        await client.post("/api/v1/api_keys/create", json={"name": "writer", "category": "general", "display_name": "writer"})
    ).json()["key"]

    anon = AsyncClient(
        transport=ASGITransport(app=create_app().app), base_url="http://test"
    )
    async with anon:
        headers = {"Authorization": f"Bearer {key}"}
        created = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"v": "x"}},
            headers=headers,
        )
        assert created.status_code == 200, created.text
        record_id = created.json()["id"]
        updated = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/update",
            json={"data": {"id": record_id, "v": "y"}},
            headers=headers,
        )
        assert updated.status_code == 200
        assert updated.json()["v"] == "y"
        deleted = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/delete",
            json={"record_id": record_id},
            headers=headers,
        )
        assert deleted.status_code == 200
