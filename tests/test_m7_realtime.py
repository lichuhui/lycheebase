"""M7 acceptance: realtime updates — subscribers receive typed events
within 1s of a record CRUD (PRD M7).

End-to-end through the SSE endpoint (/api/v1/stream): subscribe, mutate a
record, assert the typed event arrives under 1 second with the expected
payload shape (event/collection/record_id/account_id/data).
"""

import asyncio
import json
import time

import asyncpg
import pytest
from httpx import AsyncClient

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config

pytestmark = pytest.mark.integration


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
        tables = [
            row["table_name"]
            for row in await conn.fetch(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'public' AND table_name LIKE 'col\\_%'"
            )
        ]
        for table in tables:
            await conn.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')
        await conn.execute("DELETE FROM collection_field")
        await conn.execute("DELETE FROM collection")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield conn
    finally:
        await conn.close()


@pytest.fixture()
async def client():
    """Real uvicorn server — httpx's ASGITransport deadlocks on SSE streams."""
    import uvicorn

    app = create_app().app
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning"))
    task = asyncio.create_task(server.serve())
    for _ in range(50):
        if server.started:
            break
        await asyncio.sleep(0.1)
    port = server.servers[0].sockets[0].getsockname()[1]
    try:
        async with AsyncClient(base_url=f"http://127.0.0.1:{port}") as c:
            yield c
    finally:
        server.should_exit = True
        await task


async def _sse_reader(client: AsyncClient, path: str, want: int = 1) -> list[dict]:
    """Open the SSE stream, collect `want` data events, then close."""
    events: list[dict] = []
    async with client.stream("GET", path) as response:
        assert response.status_code == 200, await response.aread()
        async for line in response.aiter_lines():
            if line.startswith("data: "):
                events.append(json.loads(line[6:]))
                if len(events) >= want:
                    break
    return events


@needs_db
async def test_sse_create_event_within_1s(clean_db, client):
    """Record create reaches the SSE subscriber in under 1 second (M7)."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "m7@example.com", "password": "pw"},
    )
    collection = await client.post(
        "/api/v1/collections/create",
        json={"name": "live", "fields": [{"name": "v", "type": "text"}], "category": "general", "display_name": "live"},
    )
    cid = collection.json()["id"]

    reader = asyncio.create_task(_sse_reader(client, "/api/v1/stream"))
    await asyncio.sleep(0.3)  # let the subscription establish

    started = time.monotonic()
    created = await client.post(
        f"/api/v1/collections/{cid}/records/create",
        json={"data": {"v": "hello"}},
    )
    assert created.status_code == 200, created.text

    events = await asyncio.wait_for(reader, timeout=5)
    elapsed = time.monotonic() - started

    assert elapsed < 1.0, f"event arrived after {elapsed:.2f}s"
    assert len(events) == 1
    event = events[0]
    # typed payload shape
    assert event["event"] == "create"
    assert event["collection"] == "live"
    assert event["record_id"] == created.json()["id"]
    assert len(event["account_id"]) == 26
    assert event["data"] == {"v": "hello"}


@needs_db
async def test_sse_update_and_delete_events(clean_db, client):
    """update + delete also emit typed events (M7: record CRUD)."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "m7b@example.com", "password": "pw"},
    )
    collection = await client.post(
        "/api/v1/collections/create",
        json={"name": "live2", "fields": [{"name": "v", "type": "text"}], "category": "general", "display_name": "live2"},
    )
    cid = collection.json()["id"]
    record = await client.post(
        f"/api/v1/collections/{cid}/records/create",
        json={"data": {"v": "one"}},
    )
    rid = record.json()["id"]

    reader = asyncio.create_task(_sse_reader(client, "/api/v1/stream", want=2))
    await asyncio.sleep(0.3)

    await client.post(
        f"/api/v1/collections/{cid}/records/update",
        json={"data": {"id": rid, "v": "two"}},
    )
    await client.post(
        f"/api/v1/collections/{cid}/records/delete",
        json={"record_id": rid},
    )

    events = await asyncio.wait_for(reader, timeout=5)
    assert [e["event"] for e in events] == ["update", "delete"]
    assert events[0]["record_id"] == rid
    assert events[1]["record_id"] == rid


@needs_db
async def test_sse_requires_auth(clean_db, client):
    response = await client.get("/api/v1/stream")
    assert response.status_code == 401
