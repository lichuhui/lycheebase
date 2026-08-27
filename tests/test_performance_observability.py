"""Performance + observability tests (snackbase test_database_performance parity).

Postgres equivalents of the SQLite pragma/pool checks: hot-path query
indexes exist (seq-scan guard), observability endpoints respond with the
right shape, and loose throughput ceilings catch serious regressions without
flaking on CI.

ponytail: bounds are generous (a regression has to be 10x off to fail);
strict benchmarks belong in a dedicated load harness, not the test suite.
"""

import time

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


# ---------------------------------------------------------------------------
# Index guards (seq-scan prevention on hot paths)
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.parametrize(
    "table,column,index_name",
    [
        ("audit_log", "account_id", "idx_audit_log_account"),
        ("collection_field", "collection_id", "idx_collection_field_collection"),
        ("webhook_delivery", "webhook_id", "idx_webhook_delivery_webhook"),
    ],
)
async def test_hot_path_indexes_exist(clean_db, table, column, index_name):
    """Every account/collection/webhook-filtered read must be indexed."""
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        row = await conn.fetchrow(
            "SELECT indexname FROM pg_indexes "
            "WHERE tablename = $1 AND indexdef ILIKE $2",
            table,
            f"%{column}%",
        )
        assert row is not None, f"{table}({column}) has no index"
        assert row["indexname"] == index_name
    finally:
        await conn.close()


@needs_db
async def test_common_queries_use_index_scan(clean_db, client):
    """EXPLAIN shows an Index Scan (not Seq Scan) for the hot-path filters."""
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        # enable_seqscan=off makes the planner pick the index if it exists;
        # an absent index would then error with "could not create an index
        # scan" — the guard the test wants.
        await conn.execute("SET enable_seqscan = off")
        plan = await conn.fetchrow(
            "EXPLAIN SELECT * FROM audit_log "
            "WHERE account_id = repeat('0', 26)"
        )
        plan_str = str(plan[0])
        # With enable_seqscan=off the planner must use an index path; the
        # concrete shape may be Index Scan or Bitmap Heap Scan depending on
        # the planner's cost model — any non-seq plan satisfies the guard.
        assert "Seq Scan" not in plan_str, f"seq scan despite index: {plan_str[:200]}"
    finally:
        await conn.close()


# ---------------------------------------------------------------------------
# Observability endpoints
# ---------------------------------------------------------------------------


@needs_db
async def test_observability_endpoint_shape(clean_db, client):
    await _signup(client, "obs@example.com")
    response = await client.post("/api/v1/observability", json={})
    assert response.status_code == 200, response.text
    data = response.json()
    for key in ("queue_depth", "workers", "instances_by_status", "schedules"):
        assert key in data, f"observability missing {key}"


@needs_db
async def test_system_status_and_metrics(clean_db, client):
    await _signup(client, "sys@example.com")
    status = await client.post("/api/v1/system/status", json={})
    assert status.status_code == 200
    for key in ("db_time", "active_collections", "users", "api_version"):
        assert key in status.json()

    metrics = await client.post("/api/v1/system/metrics", json={})
    assert metrics.status_code == 200
    assert "tables" in metrics.json()


# ---------------------------------------------------------------------------
# Throughput ceilings (loose, regression-only)
# ---------------------------------------------------------------------------


@needs_db
async def test_bulk_create_throughput(clean_db, client):
    await _signup(client, "perf@example.com")
    collection = await client.post(
        "/api/v1/collections/create",
        json={"name": "perf", "fields": [{"name": "v", "type": "number"}], "category": "general", "display_name": "perf"},
    )
    cid = collection.json()["id"]
    records = [{"v": i} for i in range(100)]

    started = time.monotonic()
    response = await client.post(
        f"/api/v1/collections/{cid}/records/create_many",
        json={"records": records},
    )
    elapsed = time.monotonic() - started
    assert response.status_code == 200, response.text
    assert len(response.json()["records"]) == 100
    assert elapsed < 10, f"bulk create took {elapsed:.1f}s"


@needs_db
async def test_paginated_list_throughput(clean_db, client):
    await _signup(client, "perf2@example.com")
    collection = await client.post(
        "/api/v1/collections/create",
        json={"name": "perf2", "fields": [{"name": "v", "type": "number"}], "category": "general", "display_name": "perf2"},
    )
    cid = collection.json()["id"]
    await client.post(
        f"/api/v1/collections/{cid}/records/create_many",
        json={"records": [{"v": i} for i in range(200)]},
    )

    started = time.monotonic()
    seen = 0
    cursor = None
    for _ in range(20):  # guard against infinite loop
        body = {"limit": 50}
        if cursor:
            body["cursor"] = cursor
        response = await client.post(
            f"/api/v1/collections/{cid}/records/list",
            json=body,
        )
        assert response.status_code == 200
        data = response.json()
        seen += len(data["records"])
        cursor = data.get("next_cursor")
        if not cursor:
            break
    elapsed = time.monotonic() - started
    assert seen == 200
    assert elapsed < 10, f"paginated list took {elapsed:.1f}s"


@needs_db
async def test_aggregate_throughput(clean_db, client):
    await _signup(client, "perf3@example.com")
    collection = await client.post(
        "/api/v1/collections/create",
        json={
            "name": "perf3",
            "fields": [{"name": "qty", "type": "number"}, {"name": "grp", "type": "text"}],
        },
    )
    cid = collection.json()["id"]
    await client.post(
        f"/api/v1/collections/{cid}/records/create_many",
        json={"records": [{"qty": i % 100, "grp": f"g{i % 5}"} for i in range(200)]},
    )

    started = time.monotonic()
    response = await client.post(
        f"/api/v1/collections/{cid}/records/aggregate",
        json={
            "aggregates": [
                {"op": "sum", "field": "qty", "alias": "total"},
                {"op": "count", "field": "id", "alias": "n"},
            ],
            "group_by": ["grp"],
        },
    )
    elapsed = time.monotonic() - started
    assert response.status_code == 200, response.text
    assert len(response.json()["rows"]) == 5
    assert elapsed < 10, f"aggregate took {elapsed:.1f}s"


# ---------------------------------------------------------------------------
# M9.5: Waymark console endpoints
# ---------------------------------------------------------------------------


@needs_db
async def test_workflow_instances_list_search_and_paging(clean_db, client):
    await _signup(client, "m95@example.com")
    # seed runner_instances rows directly (waymark bridge not required)
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        has_table = await conn.fetchval(
            "SELECT count(*) FROM information_schema.tables "
            "WHERE table_schema = 'public' AND table_name = 'runner_instances'"
        )
        if not has_table:
            pytest.skip("waymark runtime tables absent (bridge not booted)")
        await conn.execute("DELETE FROM runner_instances")
        await conn.execute(
            "INSERT INTO runner_instances (instance_id, entry_node, workflow_name, "
            "current_status, created_at) VALUES "
            "('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000aa', "
            "'RecordHookWorkflow', 'completed', now() - interval '1 day'),"
            "('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000bb', "
            "'WebhookDeliveryWorkflow', 'failed', now())"
        )
    finally:
        await conn.close()

    listing = await client.post("/api/v1/workflows/instances/list", json={})
    assert listing.status_code == 200
    data = listing.json()
    assert len(data["instances"]) == 2
    assert "next_cursor" in data

    filtered = await client.post(
        "/api/v1/workflows/instances/list",
        json={"status": "failed"},
    )
    assert [i["workflow_name"] for i in filtered.json()["instances"]] == [
        "WebhookDeliveryWorkflow"
    ]

    detail = await client.post(
        "/api/v1/workflows/instances/detail",
        json={"instance_id": "00000000-0000-0000-0000-000000000001"},
    )
    assert detail.status_code == 200
    assert detail.json()["instance"]["workflow_name"] == "RecordHookWorkflow"

    exported = await client.post("/api/v1/workflows/instances/export", json={})
    assert exported.status_code == 200
    assert exported.json()["count"] == 2
