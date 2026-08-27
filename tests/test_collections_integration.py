"""M2 collection/record engine integration tests (requires Postgres).

Covers the PRD §5.3 acceptance surface: schema creation with every field
type, write -> read-back fidelity, INET/CIDR invalid-value rejection, filter
operators + and/or nesting, cursor pagination, aggregation with group_by,
account isolation, two-phase deletion, and identifier whitelist enforcement.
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


async def _signup(client: AsyncClient, email: str) -> None:
    response = await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": email, "password": "s3cret-Pass!"},
    )
    assert response.status_code == 200


async def _create_collection(
    client: AsyncClient, name: str, fields: list[dict]
) -> dict:
    response = await client.post(
        "/api/v1/collections/create",
        json={"name": name, "fields": fields},
    )
    assert response.status_code == 200, response.text
    return response.json()


# ---------------------------------------------------------------------------
# Schema engine
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_create_collection_with_all_field_types(clean_db, client):
    await _signup(client, "schema@example.com")
    all_types = [
        "text", "number", "boolean", "datetime", "date", "email", "url",
        "json", "reference", "file", "jsonb", "inet", "cidr", "macaddr",
        "macaddr8", "uuid", "money", "bit", "interval", "xml", "int4range",
        "numrange", "tsrange", "tstzrange", "daterange", "tsvector", "tsquery",
    ]
    fields = [
        {
            "name": f"f_{t}",
            "type": t,
            "options": ({"collection": "kitchen_sink"} if t == "reference" else None),
        }
        for t in all_types
    ]
    created = await _create_collection(client, "kitchen_sink", fields)

    assert created["name"] == "kitchen_sink"
    assert created["physical_table"] == "col_kitchen_sink"

    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        columns = {
            row["column_name"]: row["data_type"]
            for row in await conn.fetch(
                "SELECT column_name, data_type FROM information_schema.columns "
                "WHERE table_name = 'col_kitchen_sink'"
            )
        }
        assert columns["id"] == "text"
        assert columns["account_id"] == "text"
        assert columns["created_by"] == "text"
        assert columns["created_at"] == "timestamp with time zone"
        assert columns["f_inet"] == "inet"
        assert columns["f_cidr"] == "cidr"
        assert columns["f_jsonb"] == "jsonb"
        assert columns["f_numrange"] == "numrange"
        assert columns["f_tsvector"] == "tsvector"
        field_rows = await conn.fetch(
            "SELECT count(*) AS n FROM collection_field "
            "WHERE collection_id = $1",
            created["id"],
        )
        assert field_rows[0]["n"] == len(all_types)
    finally:
        await conn.close()


@needs_db
@pytest.mark.asyncio
async def test_identifier_whitelist_rejected(clean_db, client):
    await _signup(client, "bad@example.com")
    for bad_name in ("UPPER", "has space", "with-dash", "1starts_digit", "a" * 70):
        response = await client.post(
            "/api/v1/collections/create",
            json={"name": bad_name, "fields": []},
        )
        assert response.status_code == 422, bad_name

    response = await client.post(
        "/api/v1/collections/create",
        json={"name": "ok_name", "fields": [{"name": "bad name", "type": "text"}], "category": "general", "display_name": "ok_name"},
    )
    assert response.status_code == 422

    response = await client.post(
        "/api/v1/collections/create",
        json={"name": "ok_name", "fields": [{"name": "f", "type": "not_a_type"}], "category": "general", "display_name": "ok_name"},
    )
    assert response.status_code == 422

    # system column collision
    response = await client.post(
        "/api/v1/collections/create",
        json={"name": "ok_name", "fields": [{"name": "id", "type": "text"}], "category": "general", "display_name": "ok_name"},
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# Records: per-type write -> read-back
# ---------------------------------------------------------------------------

TYPE_CASES = [
    ("text", "hello world"),
    ("number", 3.5),
    ("boolean", True),
    ("datetime", "2024-01-15T10:30:00Z"),
    ("date", "2024-01-15"),
    ("email", "person@example.com"),
    ("url", "https://example.com/x"),
    ("json", {"a": 1, "b": [2, 3]}),
    ("jsonb", {"k": "v"}),
    ("file", {"name": "doc.pdf", "size": 10}),
    ("inet", "192.168.1.5"),
    ("cidr", "10.0.0.0/8"),
    ("macaddr", "00:11:22:33:44:55"),
    ("macaddr8", "00:11:22:33:44:55:66:77"),
    ("uuid", "123e4567-e89b-12d3-a456-426614174000"),
    ("money", "12.34"),
    ("bit", "1010"),
    ("interval", "1 day"),
    ("xml", "<root/>"),
    ("int4range", "[1,10)"),
    ("numrange", "[1.5,5.5)"),
    ("tsrange", "[2024-01-01,2024-02-01)"),
    ("tstzrange", "[2024-01-01T00:00:00Z,2024-02-01T00:00:00Z)"),
    ("daterange", "[2024-01-01,2024-02-01)"),
]


@needs_db
@pytest.mark.asyncio
async def test_per_type_write_readback(clean_db, client):
    await _signup(client, "types@example.com")
    collection = await _create_collection(
        client,
        "typed",
        [{"name": f"f_{t}", "type": t} for t, _ in TYPE_CASES],
    )
    data = {f"f_{t}": value for t, value in TYPE_CASES}
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": data},
    )
    assert response.status_code == 200, response.text
    record = response.json()

    assert record["f_text"] == "hello world"
    assert record["f_number"] == 3.5
    assert record["f_boolean"] is True
    assert record["f_email"] == "person@example.com"
    assert record["f_inet"] == "192.168.1.5"
    assert record["f_cidr"] == "10.0.0.0/8"
    assert record["f_macaddr"] == "00:11:22:33:44:55"
    assert record["f_uuid"] == "123e4567-e89b-12d3-a456-426614174000"
    assert record["f_money"] is not None
    assert record["f_json"] == {"a": 1, "b": [2, 3]}
    assert record["f_jsonb"] == {"k": "v"}
    assert record["f_file"] == {"name": "doc.pdf", "size": 10}
    assert record["f_datetime"].startswith("2024-01-15T10:30:00")
    assert record["f_date"] == "2024-01-15"
    assert record["id"] and len(record["id"]) == 26
    assert record["account_id"] and len(record["account_id"]) == 26


@needs_db
@pytest.mark.asyncio
async def test_invalid_values_rejected(clean_db, client):
    await _signup(client, "invalid@example.com")
    collection = await _create_collection(
        client,
        "strict",
        [
            {"name": "ip", "type": "inet"},
            {"name": "block", "type": "cidr"},
            {"name": "mac", "type": "macaddr"},
            {"name": "email", "type": "email"},
            {"name": "num", "type": "number"},
        ],
    )
    bad_cases = [
        {"ip": "not-an-ip"},
        {"block": "10.0.0.0/99"},
        {"mac": "not-a-mac"},
        {"email": "not-an-email"},
        {"num": "abc"},
        {"unknown_col": 1},
    ]
    for bad in bad_cases:
        response = await client.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": bad},
        )
        assert response.status_code == 422, bad


# ---------------------------------------------------------------------------
# Filters, pagination, aggregation
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_filters_and_pagination(clean_db, client):
    await _signup(client, "query@example.com")
    collection = await _create_collection(
        client,
        "people",
        [
            {"name": "name", "type": "text"},
            {"name": "age", "type": "number"},
        ],
    )
    people = [
        ("alice", 30), ("bob", 25), ("carol", 35),
        ("dave", 40), ("erin", 28), ("frank", 33),
    ]
    for name, age in people:
        response = await client.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"name": name, "age": age}},
        )
        assert response.status_code == 200

    list_url = f"/api/v1/collections/{collection['id']}/records/list"

    # gt filter
    response = await client.post(
        list_url,
        json={"filters": {"field": "age", "op": "gt", "value": 30}},
    )
    ages = [r["age"] for r in response.json()["records"]]
    assert sorted(ages) == [33, 35, 40]

    # in filter
    response = await client.post(
        list_url,
        json={"filters": {"field": "name", "op": "in", "value": ["alice", "bob"]}},
    )
    assert sorted(r["name"] for r in response.json()["records"]) == ["alice", "bob"]

    # like
    response = await client.post(
        list_url,
        json={"filters": {"field": "name", "op": "like", "value": "%an%"}},
    )
    assert sorted(r["name"] for r in response.json()["records"]) == ["frank"]

    # and / or nesting
    response = await client.post(
        list_url,
        json={
            "filters": {
                "op": "and",
                "children": [
                    {"field": "age", "op": "gte", "value": 28},
                    {
                        "op": "or",
                        "children": [
                            {"field": "name", "op": "eq", "value": "alice"},
                            {"field": "name", "op": "eq", "value": "frank"},
                        ],
                    },
                ],
            }
        },
    )
    assert sorted(r["name"] for r in response.json()["records"]) == ["alice", "frank"]

    # is_null
    response = await client.post(
        list_url,
        json={"filters": {"field": "name", "op": "is_null"}},
    )
    assert response.json()["records"] == []

    # cursor pagination
    response = await client.post(list_url, json={"limit": 2})
    page1 = response.json()
    assert len(page1["records"]) == 2
    assert page1["next_cursor"] is not None
    response = await client.post(
        list_url, json={"limit": 2, "cursor": page1["next_cursor"]}
    )
    page2 = response.json()
    assert len(page2["records"]) == 2
    ids1 = {r["id"] for r in page1["records"]}
    ids2 = {r["id"] for r in page2["records"]}
    assert ids1.isdisjoint(ids2)
    # walk to the end
    cursor = page2["next_cursor"]
    seen = len(page1["records"]) + len(page2["records"])
    while cursor:
        response = await client.post(
            list_url, json={"limit": 2, "cursor": cursor}
        )
        body = response.json()
        seen += len(body["records"])
        cursor = body["next_cursor"]
    assert seen == len(people)

    # invalid filter: unknown field / operator
    assert (
        await client.post(
            list_url, json={"filters": {"field": "nope", "op": "eq", "value": 1}}
        )
    ).status_code == 422
    assert (
        await client.post(
            list_url, json={"filters": {"field": "age", "op": "bogus", "value": 1}}
        )
    ).status_code == 422


@needs_db
@pytest.mark.asyncio
async def test_aggregation(clean_db, client):
    await _signup(client, "agg@example.com")
    collection = await _create_collection(
        client,
        "sales",
        [
            {"name": "region", "type": "text"},
            {"name": "amount", "type": "number"},
        ],
    )
    rows = [
        ("north", 100), ("north", 50), ("south", 200), ("south", 25),
    ]
    for region, amount in rows:
        await client.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"region": region, "amount": amount}},
        )

    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/aggregate",
        json={
            "aggregates": [
                {"op": "count", "field": "*", "alias": "n"},
                {"op": "sum", "field": "amount", "alias": "total"},
                {"op": "avg", "field": "amount", "alias": "avg_amount"},
            ],
            "group_by": ["region"],
        },
    )
    assert response.status_code == 200, response.text
    by_region = {row["region"]: row for row in response.json()["rows"]}
    assert by_region["north"]["n"] == 2
    assert by_region["north"]["total"] == 150
    assert by_region["south"]["total"] == 225
    assert by_region["south"]["avg_amount"] == 112.5

    # filtered aggregate
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/aggregate",
        json={
            "aggregates": [{"op": "sum", "field": "amount", "alias": "total"}],
            "filters": {"field": "region", "op": "eq", "value": "south"},
        },
    )
    assert response.json()["rows"][0]["total"] == 225


# ---------------------------------------------------------------------------
# Account isolation + two-phase delete
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_account_isolation(clean_db, client):
    await _signup(client, "owner@example.com")
    collection = await _create_collection(
        client, "secret", [{"name": "note", "type": "text"}]
    )
    await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"note": "private"}},
    )

    # second user (own cookie now) cannot see the collection
    await _signup(client, "other@example.com")
    response = await client.post("/api/v1/collections/list")
    assert response.json()["collections"] == []
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    assert response.status_code == 404


@needs_db
@pytest.mark.asyncio
async def test_two_phase_delete(clean_db, client):
    await _signup(client, "del@example.com")
    collection = await _create_collection(
        client, "doomed", [{"name": "x", "type": "text"}]
    )
    for value in ("a", "b", "c"):
        await client.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"x": value}},
        )

    # phase 1: soft delete -> hidden from list, table still exists
    response = await client.post(
        "/api/v1/collections/delete", json={"collection_id": collection["id"]}
    )
    assert response.status_code == 200
    assert response.json()["deleted_records"] == 3
    response = await client.post("/api/v1/collections/list")
    assert response.json()["collections"] == []
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        exists = await conn.fetchval(
            "SELECT to_regclass('public.col_doomed') IS NOT NULL"
        )
        assert exists is True
    finally:
        await conn.close()

    # phase 2: finalize -> table dropped, metadata purged
    response = await client.post(
        "/api/v1/collections/finalize_deletion",
        json={"collection_id": collection["id"]},
    )
    assert response.status_code == 200
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        exists = await conn.fetchval(
            "SELECT to_regclass('public.col_doomed') IS NOT NULL"
        )
        assert exists is False
        collection_row = await conn.fetchrow(
            "SELECT id FROM collection WHERE id = $1", collection["id"]
        )
        assert collection_row is None
    finally:
        await conn.close()


@needs_db
@pytest.mark.asyncio
async def test_requires_auth(clean_db, client):
    response = await client.post(
        "/api/v1/collections/list",
        json={},
    )
    assert response.status_code == 401


# ---------------------------------------------------------------------------
# Expand, batch ops, export, public collections
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_reference_expand(clean_db, client):
    await _signup(client, "expand@example.com")
    author = await _create_collection(
        client, "authors", [{"name": "full_name", "type": "text"}]
    )
    book = await _create_collection(
        client,
        "books",
        [
            {"name": "title", "type": "text"},
            {
                "name": "author",
                "type": "reference",
                "options": {"collection": "authors"},
            },
        ],
    )
    alice = await client.post(
        f"/api/v1/collections/{author['id']}/records/create",
        json={"data": {"full_name": "Alice Writer"}},
    )
    alice_id = alice.json()["id"]
    await client.post(
        f"/api/v1/collections/{book['id']}/records/create",
        json={"data": {"title": "T1", "author": alice_id}},
    )
    await client.post(
        f"/api/v1/collections/{book['id']}/records/create",
        json={"data": {"title": "T2"}},
    )

    # without expand: author stays a raw ULID
    response = await client.post(
        f"/api/v1/collections/{book['id']}/records/list", json={}
    )
    assert response.json()["records"][0]["author"] == alice_id

    # with expand: author resolved to the referenced record
    response = await client.post(
        f"/api/v1/collections/{book['id']}/records/list",
        json={"expand": ["author"]},
    )
    records = response.json()["records"]
    expanded = next(r for r in records if r["title"] == "T1")
    assert expanded["author"]["full_name"] == "Alice Writer"
    assert expanded["author"]["id"] == alice_id
    # missing reference stays None-ish
    assert next(r for r in records if r["title"] == "T2")["author"] is None


@needs_db
@pytest.mark.asyncio
async def test_batch_create_delete_export(clean_db, client):
    await _signup(client, "batch@example.com")
    collection = await _create_collection(
        client,
        "items",
        [{"name": "sku", "type": "text"}, {"name": "qty", "type": "number"}],
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create_many",
        json={"records": [{"sku": "a", "qty": 1}, {"sku": "b", "qty": 2}, {"sku": "c", "qty": 3}]},
    )
    assert response.status_code == 200, response.text
    created = response.json()["records"]
    assert len(created) == 3
    assert {r["sku"] for r in created} == {"a", "b", "c"}

    # export returns everything
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/export"
    )
    assert response.json()["count"] == 3

    # batch delete
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/delete_many",
        json={"record_ids": [created[0]["id"], created[1]["id"]]},
    )
    assert response.json()["deleted"] == 2
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/export"
    )
    assert response.json()["count"] == 1


@needs_db
@pytest.mark.asyncio
async def test_public_collection_anonymous_read(clean_db, client):
    await _signup(client, "pub@example.com")
    collection = await _create_collection(
        client, "public_info", [{"name": "note", "type": "text"}]
    )
    # make it public
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        await conn.execute(
            "UPDATE collection SET is_public = TRUE WHERE id = $1",
            collection["id"],
        )
    finally:
        await conn.close()
    await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"note": "hello world"}},
    )

    # anonymous client (no cookie): reads allowed, writes rejected
    anon = AsyncClient(
        transport=ASGITransport(app=create_app().app), base_url="http://test"
    )
    async with anon:
        response = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/list", json={}
        )
        assert response.status_code == 200
        assert response.json()["records"][0]["note"] == "hello world"
        response = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/aggregate",
            json={"aggregates": [{"op": "count", "field": "*", "alias": "n"}]},
        )
        assert response.json()["rows"][0]["n"] == 1
        # write still requires auth
        response = await anon.post(
            f"/api/v1/collections/{collection['id']}/records/create",
            json={"data": {"note": "nope"}},
        )
        assert response.status_code == 401
