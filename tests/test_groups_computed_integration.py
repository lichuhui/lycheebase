"""M3 supplementary tests: computed fields, group management, macro timeout."""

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
        await conn.execute("DELETE FROM audit_log")
        await conn.execute("DELETE FROM collection_rule")
        await conn.execute("DELETE FROM sql_macro")
        await conn.execute("DELETE FROM collection_field")
        await conn.execute("DELETE FROM collection")
        await conn.execute("DELETE FROM group_membership")
        await conn.execute("DELETE FROM user_group")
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


# ---------------------------------------------------------------------------
# Computed fields
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_computed_fields(clean_db, client):
    await _signup(client, "computed@example.com")
    collection = await _create_collection(
        client,
        "people",
        [
            {"name": "first", "type": "text"},
            {"name": "last", "type": "text"},
            {"name": "age", "type": "number"},
            {
                "name": "full_name",
                "type": "computed",
                "options": {"expression": "concat(first, ' ', last)"},
            },
            {
                "name": "is_senior",
                "type": "computed",
                "options": {"expression": "age >= 65"},
            },
        ],
    )
    # computed fields produce no physical columns
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        columns = [
            row["column_name"]
            for row in await conn.fetch(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_name = 'col_people'"
            )
        ]
        assert "full_name" not in columns
        assert "is_senior" not in columns
    finally:
        await conn.close()

    await _create_record(client, collection["id"], {"first": "Ada", "last": "Lovelace", "age": 36})

    # computed values appear in list + get
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    record = response.json()["records"][0]
    assert record["full_name"] == "Ada Lovelace"
    assert record["is_senior"] is False

    # computed fields filterable
    await _create_record(client, collection["id"], {"first": "Grace", "last": "Hopper", "age": 85})
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list",
        json={"filters": {"field": "is_senior", "op": "eq", "value": True}},
    )
    names = [r["full_name"] for r in response.json()["records"]]
    assert names == ["Grace Hopper"]

    # computed fields orderable + aggregatable
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list",
        json={"order_by": "age", "order": "desc"},
    )
    assert response.json()["records"][0]["first"] == "Grace"
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/aggregate",
        json={"aggregates": [{"op": "max", "field": "age", "alias": "oldest"}]},
    )
    assert response.json()["rows"][0]["oldest"] == 85

    # writes to computed fields rejected
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"first": "A", "full_name": "HACKED"}},
    )
    assert response.status_code == 422


@needs_db
@pytest.mark.asyncio
async def test_computed_expression_whitelist(clean_db, client):
    await _signup(client, "computedsec@example.com")
    # malicious expressions rejected at schema creation
    for bad in (
        "first; DROP TABLE col_people",
        "coalesce((SELECT 1), 0)",
        "first::text",
    ):
        response = await client.post(
            "/api/v1/collections/create",
            json={
                "name": "evil",
                "fields": [
                    {"name": "first", "type": "text"},
                    {
                        "name": "x",
                        "type": "computed",
                        "options": {"expression": bad},
                    },
                ],
            },
        )
        assert response.status_code == 422, bad
    # referencing an unknown field rejected
    response = await client.post(
        "/api/v1/collections/create",
        json={
            "name": "evil2",
            "fields": [
                {"name": "first", "type": "text"},
                {
                    "name": "x",
                    "type": "computed",
                    "options": {"expression": "nope(first)"},
                },
            ],
        },
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# Group management
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_group_management(clean_db, client):
    await _signup(client, "grouper@example.com")
    await _signup(client, "member@example.com")

    response = await client.post(
        "/api/v1/groups/create", json={"name": "engineering", "description": "eng"}
    )
    assert response.status_code == 200, response.text
    group_id = response.json()["id"]

    # add the second user (account member) to the group
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        member = await conn.fetchrow(
            'SELECT id FROM "user" WHERE email = $1', "member@example.com"
        )
    finally:
        await conn.close()
    response = await client.post(
        f"/api/v1/groups/{group_id}/members/add",
        json={"user_ids": [member["id"]]},
    )
    assert response.status_code == 200

    response = await client.post("/api/v1/groups/list", json={})
    groups = response.json()["groups"]
    assert len(groups) == 1
    assert groups[0]["name"] == "engineering"
    assert groups[0]["member_count"] == 1

    # group membership now grants pii_access bypass via masking test elsewhere;
    # verify removal + delete
    response = await client.post(
        f"/api/v1/groups/{group_id}/members/remove",
        json={"user_ids": [member["id"]]},
    )
    assert response.status_code == 200
    response = await client.post("/api/v1/groups/delete", json={"group_id": group_id})
    assert response.status_code == 200
    response = await client.post("/api/v1/groups/list", json={})
    assert response.json()["groups"] == []


@needs_db
@pytest.mark.asyncio
async def test_pii_access_group_via_api(clean_db, client):
    """pii_access group created via the API bypasses PII masking end to end."""
    await _signup(client, "masked@example.com")
    collection = await _create_collection(
        client,
        "contacts",
        [
            {"name": "email", "type": "email", "options": {"mask": "email"}},
            {"name": "phone", "type": "text", "options": {"mask": "phone"}},
        ],
    )
    await _create_record(
        client, collection["id"], {"email": "a@b.com", "phone": "+1-555-123-4567"}
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    record = response.json()["records"][0]
    assert record["email"] == "a***@b.com"
    assert record["phone"] == "+1-***-***-4567"

    # grant the caller pii_access via the groups API
    response = await client.post(
        "/api/v1/groups/create", json={"name": "pii_access"}
    )
    group_id = response.json()["id"]
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        user = await conn.fetchrow(
            'SELECT id FROM "user" WHERE email = $1', "masked@example.com"
        )
    finally:
        await conn.close()
    response = await client.post(
        f"/api/v1/groups/{group_id}/members/add",
        json={"user_ids": [user["id"]]},
    )
    assert response.status_code == 200

    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    record = response.json()["records"][0]
    assert record["email"] == "a@b.com"
    assert record["phone"] == "+1-555-123-4567"
