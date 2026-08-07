"""API Key authentication for the headless BaaS API (PRD M10).

Keys are issued with an ``lb_sk_`` prefix; only the SHA-256 hash is stored.
Requests present them as ``Authorization: Bearer lb_sk_...``; the dependency
resolves the owning account so machine clients can call the API without a
JWT session.
"""

import hashlib
from dataclasses import dataclass

from iceaxe import DBConnection


@dataclass
class ApiKeyAuth:
    account_id: str
    key_id: str
    name: str


def hash_key(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode()).hexdigest()


async def resolve_api_key(db: DBConnection, token: str) -> ApiKeyAuth | None:
    """Resolve an ``lb_sk_`` token to its account, or None when invalid."""
    if not token.startswith("lb_sk_"):
        return None
    row = await db.conn.fetchrow(
        "SELECT id, account_id, name FROM api_key "
        "WHERE key_hash = $1 AND NOT is_revoked "
        "AND (expires_at IS NULL OR expires_at > now())",
        hash_key(token),
    )
    if row is None:
        return None
    return ApiKeyAuth(
        account_id=row["account_id"], key_id=row["id"], name=row["name"]
    )
