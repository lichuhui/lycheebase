"""API key model (PRD §4.2 / M10 BaaS auth prep).

Keys are issued once as plaintext (``lb_sk_`` prefix); only the SHA-256 hash
is stored. Authentication middleware lands in M6; the management surface is
in place.
"""

from datetime import datetime

from iceaxe import Field

from lycheebase.models.base import (
    UlidMixin,
    jsonb_field,
    timestamp_field,
    ulid_field,
)

API_KEY_TABLE = "api_key"


class ApiKey(UlidMixin):
    """Issued API key (hash at rest, revocable)."""

    table_name = API_KEY_TABLE

    account_id: str = ulid_field("account_id")
    name: str
    key_hash: str = Field(unique=True)
    scopes: list[str] = jsonb_field(default_factory=list)
    is_revoked: bool = False
    expires_at: datetime | None = None
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()
