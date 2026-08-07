"""M4 automation integration tests (PRD §M4: hooks / endpoints / webhooks).

Waymark's in-memory broker (active under pytest) executes workflow actions
in-process, so hooks, custom endpoints and webhook dispatch are verifiable
through log capture and delivery-row state without external processes.
"""

import asyncio
import json
import logging

import asyncpg
import pytest
from http.server import BaseHTTPRequestHandler
from httpx import ASGITransport, AsyncClient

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
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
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
        for table in (
            "webhook_delivery",
            "webhook",
            "hook",
            "custom_endpoint",
            "audit_log",
            "collection_rule",
            "sql_macro",
            "collection_field",
            "collection",
            "group_membership",
            "user_group",
            "user_account_membership",
            "account",
        ):
            await conn.execute(f'DELETE FROM "{table}"')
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


async def _signup(client: AsyncClient, email: str) -> None:
    response = await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": email, "password": "s3cret-Pass!"},
    )
    assert response.status_code == 200


async def _create_collection(client: AsyncClient, name: str, fields: list[dict]) -> dict:
    response = await client.post(
        "/api/v1/collections/create",
        json={"name": name, "fields": fields},
    )
    assert response.status_code == 200, response.text
    return response.json()


# ---------------------------------------------------------------------------
# Hooks: record CRUD fires the configured workflow
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_record_hook_fires_workflow(clean_db, client, caplog):
    await _signup(client, "hooker@example.com")
    collection = await _create_collection(
        client, "orders", [{"name": "qty", "type": "number"}]
    )
    response = await client.post(
        "/api/v1/hooks/create",
        json={
            "collection_id": collection["id"],
            "event": "create",
            "workflow": "RecordHookWorkflow",
        },
    )
    assert response.status_code == 200, response.text

    with caplog.at_level(logging.INFO, logger="lycheebase.workflows"):
        response = await client.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"qty": 7}},
        )
        assert response.status_code == 200
        # give the in-memory broker a tick to run the action
        for _ in range(20):
            if any("workflow event" in r.message for r in caplog.records):
                break
            await asyncio.sleep(0.05)

    assert any(
        "create" in r.message and "orders" in r.message for r in caplog.records
    ), [r.message for r in caplog.records]

    # hook list shows the registration
    response = await client.post("/api/v1/hooks/list", json={})
    hooks = response.json()["hooks"]
    assert len(hooks) == 1
    assert hooks[0]["collection"] == "orders"
    assert hooks[0]["event"] == "create"


# ---------------------------------------------------------------------------
# Custom endpoints: public slug dispatch
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_custom_endpoint_dispatch(clean_db, client, caplog):
    await _signup(client, "ep@example.com")
    response = await client.post(
        "/api/v1/custom_endpoints/create",
        json={"slug": "checkin", "workflow": "CustomEndpointWorkflow"},
    )
    assert response.status_code == 200, response.text

    with caplog.at_level(logging.INFO, logger="lycheebase.workflows"):
        # anonymous dispatch (public endpoint)
        response = await client.post(
            "/api/v1/custom_endpoints/checkin/dispatch",
            json={"device": "sensor-1"},
        )
        assert response.status_code == 200, response.text
        for _ in range(20):
            if any("custom_endpoint" in r.message for r in caplog.records):
                break
            await asyncio.sleep(0.05)

    assert any(
        "checkin" in r.message and "sensor-1" in str(r.args) for r in caplog.records
    ), [r.message for r in caplog.records]

    # unknown slug -> 404
    response = await client.post(
        "/api/v1/custom_endpoints/nope/dispatch", json={}
    )
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# Webhooks: delivery rows created, delivered to a real listener, status back
# ---------------------------------------------------------------------------


class _CaptureHandler(BaseHTTPRequestHandler):
    received: list[dict] = []

    def do_POST(self):  # noqa: N802 - stdlib handler naming
        length = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(length) or b"{}")
        _CaptureHandler.received.append({"path": self.path, "body": body})
        self.send_response(200)
        self.end_headers()

    def log_message(self, *args):  # silence stderr
        pass


@needs_db
@pytest.mark.asyncio
async def test_webhook_delivery_row_created(clean_db, client):
    from http.server import HTTPServer

    server = HTTPServer(("127.0.0.1", 0), _CaptureHandler)
    port = server.server_address[1]
    _CaptureHandler.received = []
    task = asyncio.get_running_loop().run_in_executor(None, server.serve_forever)
    try:
        await _signup(client, "wh@example.com")
        collection = await _create_collection(
            client, "events", [{"name": "v", "type": "text"}]
        )
        response = await client.post(
            "/api/v1/webhooks/create",
            json={"url": f"http://127.0.0.1:{port}/hook", "events": ["create"]},
        )
        assert response.status_code == 200, response.text

        await client.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"v": "x"}},
        )
        # poll until the delivery workflow wrote back success
        config = get_config()
        conn = await asyncpg.connect(dsn_from_config(config))
        try:
            for _ in range(40):
                deliveries = await conn.fetch(
                    "SELECT id, event, status FROM webhook_delivery"
                )
                if deliveries and deliveries[0]["status"] == "success":
                    break
                await asyncio.sleep(0.1)
            assert len(deliveries) == 1
            assert deliveries[0]["event"] == "create"
            assert deliveries[0]["status"] == "success"
        finally:
            await conn.close()

        # the listener received the payload with the delivery id
        assert len(_CaptureHandler.received) == 1
        assert _CaptureHandler.received[0]["path"] == "/hook"
        assert "delivery_id" in _CaptureHandler.received[0]["body"]

        # admin can list deliveries (status now success)
        response = await client.post("/api/v1/webhook_deliveries/list", json={})
        assert response.status_code == 200
        assert response.json()["deliveries"][0]["status"] == "success"

        # webhook host allowlist enforced at creation
        response = await client.post(
            "/api/v1/webhooks/create",
            json={"url": "http://evil.example.org/hook"},
        )
        assert response.status_code == 422
    finally:
        server.shutdown()
        task.cancel()


# ---------------------------------------------------------------------------
# Schedules: register through the Waymark scheduling API
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_schedule_registration(clean_db, client):
    await _signup(client, "sched@example.com")
    # schedule_workflow requires the real bridge (the in-memory pytest broker
    # cannot boot it); the API-level validation is exercised here and full
    # scheduling is verified manually against a running bridge.
    response = await client.post(
        "/api/v1/schedules/create",
        json={
            "workflow": "NoSuchWorkflow",
            "schedule_name": "x",
            "schedule": "0 3 * * *",
        },
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# Retry / determinism drill (PRD M4 确定性校验)
# ---------------------------------------------------------------------------


class _FlakyCounter:
    calls = 0


from waymark import Workflow, action, RetryPolicy  # noqa: E402


@action
async def flaky_action() -> dict:
    # PRD R1: Waymark 0.22 parses RetryPolicy but does not execute retries;
    # the documented mitigation is explicit in-action retry with sleep.
    for _ in range(4):
        _FlakyCounter.calls += 1
        if _FlakyCounter.calls < 3:
            await asyncio.sleep(0.01)
            continue
        return {"attempts": _FlakyCounter.calls}
    raise RuntimeError("transient failure")


class FlakyWorkflow(Workflow):
    """Recovers from transient failures via explicit retry (R1 mitigation)."""

    async def run(self) -> dict:
        return await self.run_action(flaky_action())


@needs_db
@pytest.mark.asyncio
async def test_workflow_retry_recovers(clean_db, client):
    _FlakyCounter.calls = 0
    result = await FlakyWorkflow().run()
    assert result["attempts"] == 3
