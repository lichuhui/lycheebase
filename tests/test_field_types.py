"""Per-field-type write/read-back fidelity (PRD M2 acceptance: every type).

Each storage type gets its own collection + record round trip; the value
must survive create -> read. Simple types assert exact equality; exotic
types (ranges/interval/xml/tsvector...) assert non-null round trip.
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

# type -> sample value. "reference" is handled separately (needs a target row).
TYPE_CASES: dict[str, object] = {
    "text": "hello world",
    "number": 3.5,
    "boolean": True,
    "datetime": "2024-01-15T10:30:00Z",
    "date": "2024-01-15",
    "email": "person@example.com",
    "url": "https://example.com/page",
    "json": {"a": 1, "b": [2, 3]},
    "jsonb": {"k": "v"},
    "file": {"name": "doc.pdf", "size": 10},
    "inet": "192.168.1.5",
    "cidr": "10.0.0.0/8",
    "macaddr": "00:11:22:33:44:55",
    "macaddr8": "00:11:22:33:44:55:66:77",
    "uuid": "123e4567-e89b-12d3-a456-426614174000",
    "money": "12.34",
    "bit": "10101",
    "interval": "1 day",
    "xml": "<root><a>hi</a></root>",
    "int4range": "[1,10)",
    "numrange": "[1.5,5.5)",
    "tsrange": "[2024-01-01 00:00:00,2024-02-01 00:00:00)",
    "tstzrange": "[2024-01-01T00:00:00Z,2024-02-01T00:00:00Z)",
    "daterange": "[2024-01-01,2024-02-01)",
    "tsvector": "hello world",
    "tsquery": "hello & world",
}

# Types whose read-back must equal the input exactly.
EXACT_TYPES = {
    "text", "email", "url", "inet", "cidr", "macaddr", "macaddr8", "uuid",
    "bit", "date", "json", "jsonb", "file", "number",
}
BOOLEAN_TYPES = {"boolean"}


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


async def _write_and_read(client: AsyncClient, collection_id: str, data: dict) -> dict:
    response = await client.post(
        f"/api/v1/collections/{collection_id}/records/create",
        json={"data": data},
    )
    assert response.status_code == 200, response.text
    record = response.json()
    fetched = await client.post(
        f"/api/v1/collections/{collection_id}/records/get",
        json={"record_id": record["id"]},
    )
    assert fetched.status_code == 200, fetched.text
    return fetched.json()


@pytest.mark.parametrize("field_type,value", sorted(TYPE_CASES.items()))
@needs_db
async def test_field_type_write_readback(clean_db, client, field_type, value):
    await _signup(client, f"types-{field_type}@example.com")
    collection = await _create_collection(
        client,
        f"t_{field_type}",
        [{"name": "v", "type": field_type}],
    )
    record = await _write_and_read(client, collection["id"], {"v": value})
    stored = record["v"]
    assert stored is not None, f"{field_type} read back as null"
    if field_type in EXACT_TYPES:
        assert stored == value, f"{field_type}: {stored!r} != {value!r}"
    elif field_type in BOOLEAN_TYPES:
        assert stored is value
    # datetime: read back as ISO string (asyncpg timestamptz -> str).
    elif field_type == "datetime":
        assert str(stored).startswith("2024-01-15")


@needs_db
async def test_reference_type_round_trip(clean_db, client):
    """reference fields store a target record's ULID and survive round trip."""
    await _signup(client, "types-reference@example.com")
    target = await _create_collection(
        client, "authors", [{"name": "name", "type": "text"}]
    )
    author = await _write_and_read(client, target["id"], {"name": "tolkien"})
    author_id = author["id"]

    books = await _create_collection(
        client,
        "books",
        [{"name": "author", "type": "reference", "options": {"collection": "authors"}}],
    )
    book = await _write_and_read(client, books["id"], {"author": author_id})
    assert book["author"] == author_id


@needs_db
@pytest.mark.parametrize(
    "field_type,bad_value",
    [
        ("inet", "not-an-ip"),
        ("cidr", "10.0.0.0/99"),
        ("macaddr", "not-a-mac"),
        ("email", "not-an-email"),
        ("number", "abc"),
        ("uuid", "not-a-uuid"),
        ("date", "2024-13-45"),
    ],
)
async def test_invalid_value_rejected(clean_db, client, field_type, bad_value):
    await _signup(client, f"invalid-{field_type}@example.com")
    collection = await _create_collection(
        client, f"bad_{field_type}", [{"name": "v", "type": field_type}]
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"v": bad_value}},
    )
    assert response.status_code == 422, (field_type, bad_value, response.text)
