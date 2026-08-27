"""Audit integrity + checksum verification (PRD M4 GxP; snackbase parity).

The checksum must be deterministic, sensitive to every audited field, and
match a recomputation from the stored row; any tampering (payload, action,
identity) must break the verification.
"""

from datetime import datetime, timezone

import json

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.audit import calculate_checksum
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


def _args(**overrides) -> dict:
    base = dict(
        account_id="acc1",
        action="create",
        collection_name="widgets",
        record_id="rec1",
        user_id="user1",
        occurred_at=datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc),
        payload={"qty": 1, "note": "hi"},
    )
    base.update(overrides)
    return base


# ---------------------------------------------------------------------------
# Checksum unit properties
# ---------------------------------------------------------------------------


def test_checksum_deterministic():
    assert calculate_checksum(**_args()) == calculate_checksum(**_args())


def test_checksum_is_sha256_hex():
    digest = calculate_checksum(**_args())
    assert len(digest) == 64
    int(digest, 16)  # hex


@pytest.mark.parametrize(
    "override",
    [
        {"account_id": "other"},
        {"action": "delete"},
        {"collection_name": "gadgets"},
        {"record_id": "rec2"},
        {"user_id": "user2"},
        {"occurred_at": datetime(2026, 1, 2, 3, 4, 6, tzinfo=timezone.utc)},
        {"payload": {"qty": 2}},
        {"payload": {"qty": 1, "note": "hi", "extra": True}},
        {"payload": None},
        {"record_id": None},
    ],
)
def test_checksum_sensitive_to_every_field(override):
    assert calculate_checksum(**_args()) != calculate_checksum(**_args(**override))


def test_checksum_sensitive_to_payload_key_order():
    """JSON serialization is sorted, so key order must not change the digest."""
    a = calculate_checksum(**_args(payload={"a": 1, "b": 2}))
    b = calculate_checksum(**_args(payload={"b": 2, "a": 1}))
    assert a == b


# ---------------------------------------------------------------------------
# Integration: stored checksums verify; tampering is detected
# ---------------------------------------------------------------------------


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
        await conn.execute("DELETE FROM audit_log")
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


def _verify(entry: dict) -> bool:
    """Recompute the checksum from a stored audit row and compare."""
    occurred = entry["created_at"]
    if isinstance(occurred, str):
        occurred = datetime.fromisoformat(occurred)
    payload = entry["payload"]
    if isinstance(payload, str):  # asyncpg returns jsonb as str
        payload = json.loads(payload)
    expected = calculate_checksum(
        account_id=entry["account_id"],
        action=entry["action"],
        collection_name=entry["collection_name"],
        record_id=entry["record_id"],
        user_id=entry["user_id"],
        occurred_at=occurred,
        payload=payload,
    )
    return expected == entry["checksum"]


@needs_db
async def test_stored_audit_entries_verify(clean_db, client):
    """CRUD writes auditable entries whose checksums recompute from the row."""
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "integrity@example.com", "password": "pw"},
    )
    collection = await client.post(
        "/api/v1/collections/create",
        json={"name": "audited", "fields": [{"name": "x", "type": "text"}], "category": "general", "display_name": "audited"},
    )
    cid = collection.json()["id"]
    record = await client.post(
        f"/api/v1/collections/{cid}/records/create",
        json={"data": {"x": "one"}},
    )
    rid = record.json()["id"]
    await client.post(
        f"/api/v1/collections/{cid}/records/update",
        json={"data": {"id": rid, "x": "two"}},
    )
    await client.post(
        f"/api/v1/collections/{cid}/records/delete",
        json={"record_id": rid},
    )

    rows = await clean_db.fetch("SELECT * FROM audit_log ORDER BY created_at")
    assert len(rows) == 3
    assert [r["action"] for r in rows] == ["create", "update", "delete"]
    for row in rows:
        assert _verify(dict(row)), f"checksum mismatch for {row['action']} entry"


@needs_db
async def test_tampering_breaks_checksum(clean_db, client):
    await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": "tamper@example.com", "password": "pw"},
    )
    collection = await client.post(
        "/api/v1/collections/create",
        json={"name": "audited", "fields": [{"name": "x", "type": "text"}], "category": "general", "display_name": "audited"},
    )
    cid = collection.json()["id"]
    await client.post(
        f"/api/v1/collections/{cid}/records/create",
        json={"data": {"x": "one"}},
    )

    rows = await clean_db.fetch("SELECT * FROM audit_log")
    assert len(rows) == 1
    entry = dict(rows[0])
    assert _verify(entry)

    # 1) tamper the payload
    await clean_db.execute(
        "UPDATE audit_log SET payload = '{\"x\": \"HACKED\"}' WHERE id = $1",
        entry["id"],
    )
    tampered = dict(await clean_db.fetchrow("SELECT * FROM audit_log WHERE id = $1", entry["id"]))
    assert not _verify(tampered)

    # 2) tamper the action
    await clean_db.execute(
        "UPDATE audit_log SET action = 'delete' WHERE id = $1",
        entry["id"],
    )
    tampered = dict(await clean_db.fetchrow("SELECT * FROM audit_log WHERE id = $1", entry["id"]))
    assert not _verify(tampered)

    # 3) tamper the account identity (valid-length ULID to pass the CHECK)
    await clean_db.execute(
        "UPDATE audit_log SET account_id = $2 WHERE id = $1",
        entry["id"],
        "0" * 26,
    )
    tampered = dict(await clean_db.fetchrow("SELECT * FROM audit_log WHERE id = $1", entry["id"]))
    assert not _verify(tampered)
