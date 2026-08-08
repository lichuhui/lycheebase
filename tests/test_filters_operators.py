"""Filter operator + aggregation depth tests (PRD M2/M3).

Every comparison operator (eq/ne/gt/gte/lt/lte/in/not_in/like/ilike/
contains/is_null/is_not_null) is exercised against a known dataset, and each
aggregate function (count/sum/avg/min/max) is verified with group_by and
having variants.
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


async def _list_filtered(client: AsyncClient, collection_id: str, filters) -> list[dict]:
    response = await client.post(
        f"/api/v1/collections/{collection_id}/records/list",
        json={"filters": filters, "limit": 100},
    )
    assert response.status_code == 200, response.text
    return response.json()["records"]


async def _seed_orders(client: AsyncClient) -> str:
    """orders: (name, qty, status, tags, created_by) — 5 rows for operator tests."""
    await _signup(client, "ops@example.com")
    collection = await client.post(
        "/api/v1/collections/create",
        json={
            "name": "orders",
            "fields": [
                {"name": "name", "type": "text"},
                {"name": "qty", "type": "number"},
                {"name": "status", "type": "text"},
                {"name": "tags", "type": "jsonb"},
                {"name": "note", "type": "text"},
            ],
        },
    )
    assert collection.status_code == 200, collection.text
    cid = collection.json()["id"]

    rows = [
        {"name": "alpha", "qty": 5, "status": "open", "tags": ["a"], "note": "hello world"},
        {"name": "beta", "qty": 10, "status": "open", "tags": ["a", "b"], "note": "HELLO again"},
        {"name": "gamma", "qty": 15, "status": "closed", "tags": ["b"], "note": "goodbye"},
        {"name": "delta", "qty": 20, "status": "closed", "tags": [], "note": ""},
        {"name": "epsilon", "qty": 25, "status": "pending", "tags": ["c"], "note": None},
    ]
    for row in rows:
        response = await client.post(
            f"/api/v1/collections/{cid}/records/create",
            json={"data": row},
        )
        assert response.status_code == 200, response.text
    return cid


# ---------------------------------------------------------------------------
# Operators
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "filters,expected_names",
    [
        # eq / ne on text and number
        ({"op": "eq", "field": "name", "value": "alpha"}, ["alpha"]),
        ({"op": "ne", "field": "status", "value": "closed"}, ["alpha", "beta", "epsilon"]),
        ({"op": "eq", "field": "qty", "value": 15}, ["gamma"]),
        # ordering comparisons on number
        ({"op": "gt", "field": "qty", "value": 20}, ["epsilon"]),
        ({"op": "gte", "field": "qty", "value": 20}, ["delta", "epsilon"]),
        ({"op": "lt", "field": "qty", "value": 10}, ["alpha"]),
        ({"op": "lte", "field": "qty", "value": 10}, ["alpha", "beta"]),
        # in / not_in
        ({"op": "in", "field": "status", "value": ["open", "pending"]}, ["alpha", "beta", "epsilon"]),
        ({"op": "not_in", "field": "status", "value": ["open"]}, ["gamma", "delta", "epsilon"]),
        # like / ilike (case sensitivity)
        ({"op": "like", "field": "name", "value": "gam%"}, ["gamma"]),
        ({"op": "ilike", "field": "name", "value": "%LTA"}, ["delta"]),
        ({"op": "ilike", "field": "note", "value": "hello%"}, ["alpha", "beta"]),
        # contains on jsonb array
        ({"op": "contains", "field": "tags", "value": ["b"]}, ["beta", "gamma"]),
        # null checks
        ({"op": "is_null", "field": "note"}, ["epsilon"]),
        ({"op": "is_not_null", "field": "note"}, ["alpha", "beta", "gamma", "delta"]),
        # and / or nesting
        (
            {
                "op": "and",
                "children": [
                    {"op": "gte", "field": "qty", "value": 15},
                    {"op": "eq", "field": "status", "value": "closed"},
                ],
            },
            ["gamma", "delta"],
        ),
        (
            {
                "op": "or",
                "children": [
                    {"op": "eq", "field": "name", "value": "alpha"},
                    {"op": "eq", "field": "name", "value": "epsilon"},
                ],
            },
            ["alpha", "epsilon"],
        ),
    ],
)
@needs_db
async def test_filter_operators(clean_db, client, filters, expected_names):
    cid = await _seed_orders(client)
    records = await _list_filtered(client, cid, filters)
    names = {r["name"] for r in records}
    assert names == set(expected_names), (filters, sorted(names), sorted(expected_names))


@needs_db
async def test_filter_validation_errors(clean_db, client):
    cid = await _seed_orders(client)
    for bad in [
        {"op": "bogus", "field": "qty", "value": 1},  # unknown operator
        {"op": "eq", "field": "nosuch", "value": 1},  # unknown field
        {"op": "in", "field": "status", "value": "open"},  # list required
    ]:
        response = await client.post(
            f"/api/v1/collections/{cid}/records/list",
            json={"filters": bad, "limit": 10},
        )
        assert response.status_code == 422, bad


# ---------------------------------------------------------------------------
# Aggregation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "aggregates,expected",
    [
        ([{"op": "count", "field": "id", "alias": "n"}], {"n": 5}),
        ([{"op": "sum", "field": "qty", "alias": "total"}], {"total": 75}),
        ([{"op": "avg", "field": "qty", "alias": "mean"}], {"mean": 15}),
        ([{"op": "min", "field": "qty", "alias": "lo"}], {"lo": 5}),
        ([{"op": "max", "field": "qty", "alias": "hi"}], {"hi": 25}),
    ],
)
@needs_db
async def test_aggregate_functions(clean_db, client, aggregates, expected):
    cid = await _seed_orders(client)
    response = await client.post(
        f"/api/v1/collections/{cid}/records/aggregate",
        json={"aggregates": aggregates},
    )
    assert response.status_code == 200, response.text
    row = response.json()["rows"][0]
    for key, value in expected.items():
        assert row[key] == value, (aggregates, row)


@needs_db
async def test_aggregate_with_group_by_and_having(clean_db, client):
    cid = await _seed_orders(client)
    response = await client.post(
        f"/api/v1/collections/{cid}/records/aggregate",
        json={
            "aggregates": [
                {"op": "count", "field": "id", "alias": "n"},
                {"op": "sum", "field": "qty", "alias": "total"},
            ],
            "group_by": ["status"],
            "having": {"op": "gte", "field": "total", "value": 25},
        },
    )
    assert response.status_code == 200, response.text
    groups = {g["status"]: g for g in response.json()["rows"]}
    assert set(groups) == {"closed", "pending"}  # open sums to 15 (< 25)
    assert groups["closed"]["total"] == 35
    assert groups["pending"]["n"] == 1


@needs_db
async def test_aggregate_with_filters(clean_db, client):
    cid = await _seed_orders(client)
    response = await client.post(
        f"/api/v1/collections/{cid}/records/aggregate",
        json={
            "aggregates": [{"op": "count", "field": "id", "alias": "n"}],
            "filters": {"op": "eq", "field": "status", "value": "closed"},
        },
    )
    assert response.status_code == 200
    assert response.json()["rows"][0]["n"] == 2
