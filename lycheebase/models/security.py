"""Security models: collection rules, SQL macros, audit log (PRD §M4).

``collection_rule`` holds per-collection row-level rules for the 5 operations
(list/view/create/update/delete) plus per-operation field visibility lists.
Rules are JSON filter specs (the query engine's format) that may embed
``macro`` nodes; null/empty means unrestricted within the account.

``audit_log`` is append-only (GxP): entries carry a SHA-256 checksum over the
recorded fields, ULID-ordered ids for time-based archival.
"""

from datetime import datetime
from typing import Any

from iceaxe import Field

from lycheebase.models.base import (
    UlidMixin,
    jsonb_field,
    timestamp_field,
    ulid_field,
)

COLLECTION_RULE_TABLE = "collection_rule"
SQL_MACRO_TABLE = "sql_macro"
AUDIT_LOG_TABLE = "audit_log"


class CollectionRule(UlidMixin):
    """Per-collection access rules for the 5 record operations."""

    table_name = COLLECTION_RULE_TABLE

    collection_id: str = ulid_field("collection_id")
    list_rule: Any | None = jsonb_field(default=None)
    view_rule: Any | None = jsonb_field(default=None)
    create_rule: Any | None = jsonb_field(default=None)
    update_rule: Any | None = jsonb_field(default=None)
    delete_rule: Any | None = jsonb_field(default=None)
    list_fields: str = "*"
    view_fields: str = "*"
    create_fields: str = "*"
    update_fields: str = "*"
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()


class SqlMacro(UlidMixin):
    """User-defined SQL macro: named SQL fragment inlined at compile time."""

    table_name = SQL_MACRO_TABLE

    account_id: str = ulid_field("account_id")
    name: str = Field(unique=True)
    body: str
    description: str | None = None
    is_active: bool = True
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()


class AuditLog(UlidMixin):
    """Append-only audit entry for record operations (GxP)."""

    table_name = AUDIT_LOG_TABLE

    account_id: str = ulid_field("account_id")
    user_id: str = ulid_field("user_id")
    action: str  # create | update | delete
    collection_id: str | None = None
    collection_name: str | None = None
    record_id: str | None = None
    payload: dict[str, Any] | None = jsonb_field(default=None)
    checksum: str
    created_at: datetime = timestamp_field()
