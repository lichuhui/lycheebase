"""Base LycheeBase model helpers.

ULID primary keys stored as 26-char strings (Crockford base32) in a
``varchar`` column with a ``char_length = 26`` CHECK constraint. Iceaxe cannot
emit ``char(26)`` (Postgres reports ``character``, which its migration
introspection rejects), so the length invariant is enforced by the check.
"""

from datetime import datetime, timezone
from typing import Any

from iceaxe import Field, TableBase  # type: ignore[import]
from iceaxe.postgres import PostgresDateTime  # type: ignore[import]
from iceaxe.sql_types import ColumnType  # type: ignore[import]
from ulid import ULID

_ULID_LENGTH = 26


def ulid_pk() -> Field:
    """ULID primary key: 26-char string, ``varchar`` + length CHECK."""
    return Field(
        primary_key=True,
        default_factory=lambda: str(ULID()),
        explicit_type=ColumnType.VARCHAR,
        check_expression=f"char_length(id) = {_ULID_LENGTH}",
    )


def ulid_field(column_name: str) -> Field:
    """ULID reference column (FK target): 26-char string + length CHECK."""
    return Field(
        default_factory=lambda: str(ULID()),
        explicit_type=ColumnType.VARCHAR,
        check_expression=f"char_length({column_name}) = {_ULID_LENGTH}",
    )


class UlidMixin(TableBase, autodetect=False):
    """Mixin that overrides ``id`` with a 26-char ULID primary key."""

    id: str = ulid_pk()


def timestamp_now() -> datetime:
    """UTC now with timezone info, for consistent timezone-aware timestamps."""
    return datetime.now(timezone.utc)


def timestamp_field() -> Field:
    """Timezone-aware UTC timestamp column (Postgres ``timestamptz``)."""
    return Field(
        default_factory=timestamp_now,
        postgres_config=PostgresDateTime(timezone=True),
    )


_UNSET = object()


def jsonb_field(default: Any = _UNSET, default_factory: Any = _UNSET) -> Field:
    """Iceaxe JSONB field with explicit PG type annotation."""
    kwargs: dict[str, Any] = {"is_json": True, "explicit_type": ColumnType.JSONB}
    if default is not _UNSET:
        kwargs["default"] = default
    if default_factory is not _UNSET:
        kwargs["default_factory"] = default_factory
    return Field(**kwargs)
