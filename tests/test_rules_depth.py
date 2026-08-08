"""Five-operation rule engine depth tests (PRD M3 acceptance).

Each operation (list/view/create/update/delete) is parameterized across rule
shapes — filter specs (eq/gt/in), nested and/or, macro nodes (@owns_record /
@has_role) — with allow/deny matrices, plus field-level allowlists
(create/view/update fields).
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


async def _create_collection(client: AsyncClient, name: str, fields: list[dict]) -> dict:
    response = await client.post(
        "/api/v1/collections/create",
        json={"name": name, "fields": fields},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _create_record(client: AsyncClient, collection_id: str, data: dict) -> dict:
    response = await client.post(
        f"/api/v1/collections/{collection_id}/records/create",
        json={"data": data},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _set_rules(client: AsyncClient, collection_id: str, **rules) -> None:
    response = await client.post(
        f"/api/v1/collections/{collection_id}/rules/update",
        json=rules,
    )
    assert response.status_code == 200, response.text


async def _seed_docs(client: AsyncClient) -> dict:
    """docs: 4 rows (status, owner, qty) for rule matrices."""
    await _signup(client, "rules@example.com")
    collection = await _create_collection(
        client,
        "docs",
        [
            {"name": "status", "type": "text"},
            {"name": "owner", "type": "text"},
            {"name": "qty", "type": "number"},
        ],
    )
    for row in [
        {"status": "published", "owner": "alice", "qty": 5},
        {"status": "published", "owner": "bob", "qty": 15},
        {"status": "draft", "owner": "alice", "qty": 25},
        {"status": "archived", "owner": "carol", "qty": 35},
    ]:
        await _create_record(client, collection["id"], row)
    return collection


# ---------------------------------------------------------------------------
# list / view: row filtering
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "rule,expected_statuses",
    [
        ({"field": "status", "op": "eq", "value": "published"}, {"published"}),
        ({"field": "qty", "op": "gt", "value": 10}, {"published", "draft", "archived"}),
        ({"field": "owner", "op": "in", "value": ["alice", "bob"]}, {"published", "draft"}),
        # nested and / or
        (
            {
                "op": "and",
                "children": [
                    {"field": "status", "op": "eq", "value": "published"},
                    {"field": "qty", "op": "gte", "value": 10},
                ],
            },
            {"published"},
        ),
        (
            {
                "op": "or",
                "children": [
                    {"field": "owner", "op": "eq", "value": "alice"},
                    {"field": "status", "op": "eq", "value": "archived"},
                ],
            },
            {"published", "draft", "archived"},
        ),
        # macro: owns_record — the seeding user created every row
        ({"op": "macro", "name": "@owns_record"}, {"published", "draft", "archived"}),
        # no rule at all → everything
        (None, {"published", "draft", "archived"}),
    ],
)
@needs_db
async def test_list_rule_filters(clean_db, client, rule, expected_statuses):
    collection = await _seed_docs(client)
    await _set_rules(client, collection["id"], list_rule=rule)
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list",
        json={"limit": 100},
    )
    assert response.status_code == 200, response.text
    statuses = {r["status"] for r in response.json()["records"]}
    assert statuses == expected_statuses, (rule, sorted(statuses))


@needs_db
async def test_view_rule_denies_nonmatching(clean_db, client):
    collection = await _seed_docs(client)
    # Only owner=alice rows are viewable.
    await _set_rules(
        client, collection["id"], view_rule={"field": "owner", "op": "eq", "value": "alice"}
    )
    # view_rule constrains detail reads; list is governed by list_rule.
    listing = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list",
        json={"limit": 100},
    )
    assert listing.status_code == 200
    assert len(listing.json()["records"]) == 4

    # get on a non-matching record id → 404 (hidden)
    rows = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list",
        json={"limit": 100},
    )
    non_matching_id = next(r["id"] for r in rows.json()["records"] if r["owner"] == "bob")
    fetched = await client.post(
        f"/api/v1/collections/{collection['id']}/records/get",
        json={"record_id": non_matching_id},
    )
    assert fetched.status_code == 404


# ---------------------------------------------------------------------------
# create: rule gate + field allowlist
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "rule,payload,expected_status",
    [
        # rule allows status in (open, pending)
        ({"field": "status", "op": "in", "value": ["open", "pending"]}, {"status": "open", "owner": "a"}, 200),
        ({"field": "status", "op": "in", "value": ["open", "pending"]}, {"status": "closed", "owner": "a"}, 403),
        # macro gate: admin role (signup users are admins) vs unknown role
        ({"op": "macro", "name": "@has_role", "args": ["admin"]}, {"status": "open", "owner": "a"}, 200),
        ({"op": "macro", "name": "@has_role", "args": ["ghost-role"]}, {"status": "open", "owner": "a"}, 403),
    ],
)
@needs_db
async def test_create_rule_gate(clean_db, client, rule, payload, expected_status):
    collection = await _seed_docs(client)
    await _set_rules(client, collection["id"], create_rule=rule)
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": payload},
    )
    assert response.status_code == expected_status, (rule, payload, response.text)


@needs_db
async def test_create_field_allowlist(clean_db, client):
    collection = await _seed_docs(client)
    # only the owner field may be written on create
    await _set_rules(client, collection["id"], create_fields="owner")
    ok = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"owner": "zed"}},
    )
    assert ok.status_code == 200, ok.text
    denied = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"owner": "zed", "status": "open"}},
    )
    assert denied.status_code == 403, denied.text


# ---------------------------------------------------------------------------
# update / delete: allow/deny matrix
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "rule_name,rule,payload_ok,payload_denied",
    [
        # update rule: only status=published rows may change; qty change allowed
        (
            "update_rule",
            {"field": "status", "op": "eq", "value": "published"},
            {"qty": 99},
            {"qty": 99},
        ),
        # delete rule: only archived rows may be deleted
        ("delete_rule", {"field": "status", "op": "eq", "value": "archived"}, {}, {}),
    ],
)
@needs_db
async def test_update_delete_rule_matrix(
    clean_db, client, rule_name, rule, payload_ok, payload_denied
):
    collection = await _seed_docs(client)
    await _set_rules(client, collection["id"], **{rule_name: rule})

    rows = (
        await client.post(
            f"/api/v1/collections/{collection['id']}/records/list",
            json={"limit": 100},
        )
    ).json()["records"]
    allowed_status = "published" if rule_name == "update_rule" else "archived"
    matching = next(r for r in rows if r["status"] == allowed_status)
    other = next(r for r in rows if r["status"] != allowed_status)

    if rule_name == "update_rule":
        ok = await client.post(
            f"/api/v1/collections/{collection['id']}/records/update",
            json={"data": {**payload_ok, "id": matching["id"]}},
        )
        assert ok.status_code == 200, ok.text
        denied = await client.post(
            f"/api/v1/collections/{collection['id']}/records/update",
            json={"data": {**payload_denied, "id": other["id"]}},
        )
        assert denied.status_code == 403, denied.text
    else:
        ok = await client.post(
            f"/api/v1/collections/{collection['id']}/records/delete",
            json={"record_id": matching["id"]},
        )
        assert ok.status_code == 200, ok.text
        denied = await client.post(
            f"/api/v1/collections/{collection['id']}/records/delete",
            json={"record_id": other["id"]},
        )
        assert denied.status_code == 403, denied.text


@needs_db
async def test_update_field_allowlist(clean_db, client):
    collection = await _seed_docs(client)
    await _set_rules(client, collection["id"], update_fields="qty")
    row = (
        await client.post(
            f"/api/v1/collections/{collection['id']}/records/list",
            json={"limit": 1},
        )
    ).json()["records"][0]

    ok = await client.post(
        f"/api/v1/collections/{collection['id']}/records/update",
        json={"data": {"id": row["id"], "qty": 1}},
    )
    assert ok.status_code == 200, ok.text

    denied = await client.post(
        f"/api/v1/collections/{collection['id']}/records/update",
        json={"data": {"id": row["id"], "status": "hacked"}},
    )
    assert denied.status_code == 403, denied.text


@needs_db
async def test_view_field_visibility(clean_db, client):
    collection = await _seed_docs(client)
    # list_fields shapes list responses; view_fields shapes detail responses.
    await _set_rules(
        client,
        collection["id"],
        list_fields="status",
        view_fields="status,qty",
    )
    row = (
        await client.post(
            f"/api/v1/collections/{collection['id']}/records/list",
            json={"limit": 1},
        )
    ).json()["records"][0]
    assert "status" in row
    assert "owner" not in row
    assert "qty" not in row  # list view: only status

    detail = await client.post(
        f"/api/v1/collections/{collection['id']}/records/get",
        json={"record_id": row["id"]},
    )
    assert detail.status_code == 200
    detail_row = detail.json()
    assert "qty" in detail_row  # detail view: status + qty
    assert "owner" not in detail_row
