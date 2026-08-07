"""Audit logging (PRD §M4, GxP): append-only entries with SHA-256 checksums.

Port of snackbase ``audit_checksum``: the checksum covers every recorded
field so tampering with an entry breaks the chain check. Entries are written
by the record service on create/update/delete.
"""

import hashlib
import json
from datetime import datetime, timezone
from typing import Any

from iceaxe import DBConnection
from ulid import ULID


def calculate_checksum(
    *,
    account_id: str,
    action: str,
    collection_name: str,
    record_id: str | None,
    user_id: str,
    occurred_at: datetime,
    payload: dict[str, Any] | None,
) -> str:
    """SHA-256 over the canonical JSON of the audit fields."""
    data = {
        "account_id": account_id,
        "action": action,
        "collection_name": collection_name,
        "record_id": record_id,
        "user_id": user_id,
        "occurred_at": occurred_at.isoformat(),
        "payload": payload,
    }
    json_str = json.dumps(data, sort_keys=True, default=str)
    return hashlib.sha256(json_str.encode("utf-8")).hexdigest()


async def write_audit(
    db: DBConnection,
    *,
    account_id: str,
    user_id: str,
    action: str,
    collection_name: str,
    record_id: str | None = None,
    collection_id: str | None = None,
    payload: dict[str, Any] | None = None,
) -> None:
    """Append an audit entry (id = ULID, so entries are time-ordered)."""
    occurred_at = datetime.now(timezone.utc)
    checksum = calculate_checksum(
        account_id=account_id,
        action=action,
        collection_name=collection_name,
        record_id=record_id,
        user_id=user_id,
        occurred_at=occurred_at,
        payload=payload,
    )
    await db.conn.execute(
        "INSERT INTO audit_log (id, account_id, user_id, action, "
        "collection_id, collection_name, record_id, payload, checksum, created_at) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        str(ULID()),
        account_id,
        user_id,
        action,
        collection_id,
        collection_name,
        record_id,
        json.dumps(payload, default=str) if payload is not None else None,
        checksum,
        occurred_at,
    )
