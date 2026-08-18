"""Schema engine: runtime DDL for dynamic collections (PRD §4.3).

Dynamic record tables are created through parameterized SQL on the raw
asyncpg connection (``db.conn``). Every table/column name passes an identifier
whitelist (PRD R6) so untrusted schema input can never reach DDL. The dynamic
tables live outside the iceaxe migration registry; migrations never touch
them (``ignore_tables`` applies to Waymark-managed tables only).
"""

import json
import re
from typing import Any, Sequence

from iceaxe import DBConnection
from ulid import ULID

from lycheebase.models import Collection, CollectionField
from lycheebase.services.types import get_field_type
IDENTIFIER_RE = re.compile(r"^[a-z][a-z0-9_]{0,62}$")

SYSTEM_COLUMNS = ("id", "account_id", "created_by", "created_at", "updated_at", "updated_by")


def validate_identifier(name: str, kind: str = "name") -> str:
    """Whitelist a table/column/collection name (lowercase snake_case)."""
    if not isinstance(name, str) or not IDENTIFIER_RE.match(name):
        raise ValueError(
            f"invalid {kind} {name!r}: must match {IDENTIFIER_RE.pattern}"
        )
    return name


def generate_table_name(collection_name: str) -> str:
    """Physical table name for a collection (snackbase-compatible prefix)."""
    return f"col_{validate_identifier(collection_name).lower()}"



def _from_row(model_type: type, row: Any, json_columns: tuple[str, ...]):
    """Build a TableBase model from a raw row, decoding jsonb strings."""
    data = dict(row)
    for column in json_columns:
        value = data.get(column)
        if isinstance(value, str):
            try:
                data[column] = json.loads(value)
            except json.JSONDecodeError:
                pass
    return model_type(**data)


def _collection_from_row(row: Any) -> Collection:
    return _from_row(Collection, row, ("settings",))


def _collection_field_from_row(row: Any) -> CollectionField:
    return _from_row(CollectionField, row, ("default_value", "options"))




def _merge_support_default_search(field: dict[str, Any]) -> dict[str, Any]:
    """support_default_search（默认搜索）标记：顶层 FieldDef 或 options 均可传入，并入 options."""
    merged = dict(field.get("options") or {})
    if field.get("support_default_search") is not None:
        merged["support_default_search"] = bool(field["searchable"])
    return merged

def _validate_field_defs(fields: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate a schema definition list; returns normalized field dicts."""
    names: set[str] = set()
    normalized: list[dict[str, Any]] = []
    for index, field in enumerate(fields):
        if not isinstance(field, dict):
            raise ValueError("each field must be an object")
        name = validate_identifier(str(field.get("name", "")), "field name")
        if name in SYSTEM_COLUMNS:
            raise ValueError(f"field name {name!r} collides with a system column")
        if name in names:
            raise ValueError(f"duplicate field name {name!r}")
        names.add(name)
        field_type = str(field.get("type", ""))
        get_field_type(field_type)  # raises on unknown types
        options = field.get("options") or {}
        if field_type == "computed":
            expression = options.get("expression")
            if not isinstance(expression, str) or not expression.strip():
                raise ValueError(
                    f"computed field {name!r} requires options.expression"
                )
            validate_computed_expression(
                expression,
                {
                    str(f["name"])
                    for f in [*normalized, *fields]
                    if isinstance(f.get("name"), str)
                },
            )
        if field_type == "reference":
            target = options.get("collection")
            if not isinstance(target, str):
                raise ValueError(
                    f"reference field {name!r} requires options.collection"
                )
            validate_identifier(target, "reference collection")
            # 多对多引用无物理列（写 reference_link 中间表）→ NOT NULL 无意义且会炸 INSERT
            if options.get("relation") == "many_to_many":
                field["required"] = False
        if field_type == "varchar":
            # max_length / pattern may arrive top-level (FieldDef) or in options
            raw_options = field.get("options") or {}
            merged = dict(raw_options)
            max_length = field.get("max_length") or raw_options.get("max_length")
            pattern = field.get("pattern") or raw_options.get("pattern")
            if max_length is not None:
                try:
                    max_length = int(max_length)
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"varchar field {name!r}: max_length must be an integer") from exc
                if not 1 <= max_length <= 65535:
                    raise ValueError(f"varchar field {name!r}: max_length must be between 1 and 65535")
                merged["max_length"] = max_length
            if pattern:
                try:
                    re.compile(pattern)
                except re.error as exc:
                    raise ValueError(f"varchar field {name!r}: invalid pattern {pattern!r}: {exc}") from exc
                merged["pattern"] = pattern
            field = {**field, "options": merged}
        normalized.append(
            {
                "name": name,
                "type": field_type,
                "label": (field.get("label") or "").strip() or None,
                "tips": (field.get("tips") or "").strip() or None,
                "required": bool(field.get("required", False)),
                "unique": bool(field.get("unique", False)),
                "default_value": field.get("default"),
                "options": _merge_support_default_search(field),
                "sort_order": index,
            }
        )
    return normalized


def validate_computed_expression(
    expression: str, valid_fields: set[str]
) -> str:
    """Whitelist-validate a computed field expression (PRD §M4).

    Allowed: whitelisted function names, references to sibling (non-computed)
    fields, literals, arithmetic/comparison operators. Rejects statements,
    casts, params and unknown identifiers so user expressions can only
    reference known columns through controlled functions.
    """
    if ";" in expression or "::" in expression or "$" in expression:
        raise ValueError("computed expression contains forbidden constructs")
    if re.search(
        r"\b(select|insert|update|delete|drop|alter|create|truncate"
        r"|grant|revoke|copy|execute|call)\b",
        expression,
        re.IGNORECASE,
    ):
        raise ValueError("computed expression contains SQL statements")
    words = set(re.findall(r"[A-Za-z_][A-Za-z0-9_]*", expression))
    bad = words - _ALLOWED_COMPUTED_FUNCS - valid_fields
    if bad:
        raise ValueError(
            f"computed expression references unknown identifiers: {sorted(bad)}"
        )
    return expression


_ALLOWED_COMPUTED_FUNCS = frozenset(
    {
        "concat", "upper", "lower", "length", "trim", "substr", "replace",
        "coalesce", "nullif", "abs", "round", "ceil", "floor", "now",
    }
)


def _column_def(field: dict[str, Any], with_default: bool = False) -> str:
    definition = get_field_type(field["type"])
    sql_type = definition.sql
    if field["type"] == "varchar":
        max_length = int((field.get("options") or {}).get("max_length") or 255)
        sql_type = f"VARCHAR({max_length})"
    parts = [f'"{field["name"]}"', sql_type]
    if field["required"]:
        parts.append("NOT NULL")
    if field["unique"]:
        parts.append("UNIQUE")
    # ALTER TABLE ADD COLUMN on a table with existing rows needs a DEFAULT
    # to backfill NULLs before NOT NULL can apply.
    if with_default and field["required"]:
        parts.append(
            "DEFAULT "
            + {
                "number": "0",
                "money": "0",
                "interval": "0",
                "boolean": "false",
                "datetime": "now()",
                "date": "now()",
                "json": "'{}'",
                "jsonb": "'{}'",
            }.get(field["type"], "''")
        )
    return " ".join(parts)


class SchemaEngine:
    """Creates/updates/deletes dynamic collection tables and their metadata."""

    def __init__(self, db: DBConnection) -> None:
        self.db = db

    async def create_collection(
        self,
        *,
        account_id: str,
        name: str,
        fields: Sequence[dict[str, Any]],
        created_by: str,
        category: str = "General",
        display_name: str | None = None,
        data_source: str = "user",
        description: str | None = None,
        is_public: bool = False,
    ) -> Collection:
        """Create a collection: DDL + metadata rows (transactional)."""
        validate_identifier(name)
        field_defs = _validate_field_defs(fields)
        physical_table = generate_table_name(name)

        existing = await self.db.conn.fetchrow(
            "SELECT id FROM collection WHERE account_id = $1 AND name = $2 AND NOT is_deleted",
            account_id,
            name,
        )
        if existing:
            raise ValueError(f"collection {name!r} already exists")
        if await self.db.conn.fetchval(
            "SELECT 1 FROM collection WHERE physical_table = $1", physical_table
        ):
            raise ValueError(f"physical table {physical_table!r} already exists")

        column_sql = ", ".join(
            _column_def(f) for f in field_defs if f["type"] != "computed"
        )
        create_sql = (
            "CREATE TABLE "
            f'"{physical_table}" ('
            'id text PRIMARY KEY, '
            'account_id text NOT NULL, '
            'created_by text NOT NULL, '
            'created_at timestamptz NOT NULL DEFAULT now(), '
            "updated_by text NOT NULL DEFAULT '', "
            'updated_at timestamptz NOT NULL DEFAULT now()'
            f'{", " + column_sql if column_sql else ""})'
        )
        collection = Collection(
            account_id=account_id,
            name=name,
            physical_table=physical_table,
            category=category or "General",
            display_name=display_name or name,
            data_source=data_source if data_source in ("user", "system") else "user",
            description=description,
            is_public=is_public,
            created_by=created_by,
        )
        try:
            async with self.db.conn.transaction():
                await self.db.conn.execute(create_sql)
                await self._enable_rls(physical_table)
                await self.db.insert([collection])
                field_records = [
                    CollectionField(
                        collection_id=collection.id,
                        name=field["name"],
                        field_type=field["type"],
                        label=field.get("label"),
                        tips=field.get("tips"),
                        required=field["required"],
                        unique=field["unique"],
                        default_value=field["default_value"],
                        options=field["options"],
                        sort_order=field["sort_order"],
                    )
                    for field in field_defs
                ]
                await self.db.insert(field_records)
        except BaseException:
            # Best-effort rollback of the physical table if metadata insert fails.
            await self.db.conn.execute(f'DROP TABLE IF EXISTS "{physical_table}"')
            raise
        await self._sync_composite_unique(collection)
        return collection

    async def add_fields(
        self, collection: Collection, fields: Sequence[dict[str, Any]]
    ) -> list[CollectionField]:
        """Add columns to an existing collection (ALTER TABLE + metadata)."""
        field_defs = _validate_field_defs(fields)
        existing = {
            row["name"]
            for row in await self.db.conn.fetch(
                "SELECT name FROM collection_field WHERE collection_id = $1",
                collection.id,
            )
        }
        created: list[CollectionField] = []
        async with self.db.conn.transaction():
            for field in field_defs:
                if field["name"] in existing:
                    raise ValueError(
                        f"field {field['name']!r} already exists on {collection.name!r}"
                    )
                await self.db.conn.execute(
                    f'ALTER TABLE "{collection.physical_table}" '
                    f"ADD COLUMN {_column_def(field, with_default=True)}"
                )
                record = CollectionField(
                    collection_id=collection.id,
                    name=field["name"],
                    field_type=field["type"],
                    label=field.get("label"),
                    tips=field.get("tips"),
                    required=field["required"],
                    unique=field["unique"],
                    default_value=field["default_value"],
                    options=field["options"],
                    sort_order=field["sort_order"],
                )
                created.append(record)
        await self.db.insert(created)
        await self._sync_composite_unique(collection)
        return created

    async def update_collection(
        self,
        collection: Collection,
        *,
        name: str | None = None,
        category: str | None = None,
        display_name: str | None = None,
        description: str | None = None,
        is_public: bool | None = None,
        data_source: str | None = None,
    ) -> Collection:
        """Update collection metadata (name/description/is_public)."""
        if name is not None and name != collection.name:
            if not name or not name.replace("_", "").isalnum():
                raise ValueError("name must be letters, numbers, underscores")
            dupe = await self.db.conn.fetchval(
                "SELECT 1 FROM collection WHERE name = $1 AND account_id = $2 "
                "AND id != $3 AND is_deleted = FALSE",
                name,
                collection.account_id,
                collection.id,
            )
            if dupe:
                raise ValueError(f"collection {name!r} already exists")
        sets: list[str] = []
        params: list[Any] = []
        if name is not None and name != collection.name:
            params.append(name)
            sets.append(f"name = ${len(params)}")
        if category is not None:
            params.append(category)
            sets.append(f"category = ${len(params)}")
        if display_name is not None:
            params.append(display_name)
            sets.append(f"display_name = ${len(params)}")
        if description is not None:
            params.append(description)
            sets.append(f"description = ${len(params)}")
        if is_public is not None:
            params.append(is_public)
            sets.append(f"is_public = ${len(params)}")
        if data_source is not None and data_source != collection.data_source:
            if data_source not in ("user", "system"):
                raise ValueError("data_source must be 'user' or 'system'")
            params.append(data_source)
            sets.append(f"data_source = ${len(params)}")
        if sets:
            params.append(collection.id)
            await self.db.conn.execute(
                f"UPDATE collection SET {', '.join(sets)} WHERE id = ${len(params)}",
                *params,
            )
        return await self.get_collection(collection.account_id, collection.id)

    async def remove_field(self, collection: Collection, field_name: str) -> None:
        """Drop a user-defined column + its metadata."""
        row = await self.db.conn.fetchrow(
            "SELECT id FROM collection_field "
            "WHERE collection_id = $1 AND name = $2",
            collection.id,
            field_name,
        )
        if row is None:
            raise ValueError(f"field {field_name!r} not found")
        async with self.db.conn.transaction():
            await self.db.conn.execute(
                f'ALTER TABLE "{collection.physical_table}" '
                f'DROP COLUMN IF EXISTS "{field_name}"'
            )
            await self.db.conn.execute(
                "DELETE FROM collection_field WHERE id = $1", row["id"]
            )

    async def update_field(
        self,
        collection: Collection,
        field_name: str,
        *,
        required: bool | None = None,
        unique: bool | None = None,
        support_default_search: bool | None = None,
        encrypted: bool | None = None,
        label: str | None = None,
        tips: str | None = None,
        options: dict | None = None,
    ) -> CollectionField:
        """Toggle required (NOT NULL) / unique constraint on a column."""
        row = await self.db.conn.fetchrow(
            "SELECT * FROM collection_field "
            "WHERE collection_id = $1 AND name = $2",
            collection.id,
            field_name,
        )
        if row is None:
            raise ValueError(f"field {field_name!r} not found")
        field = _collection_field_from_row(row)
        async with self.db.conn.transaction():
            if required is not None and required != field.required:
                action = "SET NOT NULL" if required else "DROP NOT NULL"
                await self.db.conn.execute(
                    f'ALTER TABLE "{collection.physical_table}" '
                    f'ALTER COLUMN "{field_name}" {action}'
                )
                await self.db.conn.execute(
                    "UPDATE collection_field SET required = $1 "
                    "WHERE collection_id = $2 AND name = $3",
                    required,
                    collection.id,
                    field_name,
                )
                field.required = required
            if unique is not None and unique != field.unique:
                index_name = f"uq_{collection.physical_table}_{field_name}"
                if unique:
                    await self.db.conn.execute(
                        f'CREATE UNIQUE INDEX IF NOT EXISTS "{index_name}" '
                        f'ON "{collection.physical_table}" ("{field_name}") '
                        "WHERE account_id IS NOT NULL"
                    )
                else:
                    await self.db.conn.execute(f'DROP INDEX IF EXISTS "{index_name}"')
                await self.db.conn.execute(
                    "UPDATE collection_field SET unique = $1 "
                    "WHERE collection_id = $2 AND name = $3",
                    unique,
                    collection.id,
                    field_name,
                )
                field.unique = unique
        if support_default_search is not None and support_default_search != (field.options or {}).get("support_default_search"):
            # iceaxe 预处理会破坏 jsonb 字面量（'null'::jsonb 等）→ 改为 Python 读-改-写整个 options
            new_options = json.dumps({**(field.options or {}), "support_default_search": support_default_search})
            await self.db.conn.execute(
                "UPDATE collection_field SET options = $1::jsonb "
                "WHERE collection_id = $2 AND name = $3",
                new_options, collection.id, field_name,
            )
            field.options = {**(field.options or {}), "support_default_search": support_default_search}
        if encrypted is not None and encrypted != bool((field.options or {}).get("encrypted")):
            new_options = json.dumps({**(field.options or {}), "encrypted": encrypted})
            await self.db.conn.execute(
                "UPDATE collection_field SET options = $1::jsonb "
                "WHERE collection_id = $2 AND name = $3",
                new_options, collection.id, field_name,
            )
            field.options = {**(field.options or {}), "encrypted": encrypted}
        if label is not None and label != field.label:
            await self.db.conn.execute(
                "UPDATE collection_field SET label = $1 WHERE collection_id = $2 AND name = $3",
                label or None, collection.id, field_name,
            )
            field.label = label or None
        if tips is not None and tips != field.tips:
            await self.db.conn.execute(
                "UPDATE collection_field SET tips = $1 WHERE collection_id = $2 AND name = $3",
                tips or None, collection.id, field_name,
            )
            field.tips = tips or None
        if options is not None:
            current = field.options or {}
            if isinstance(current, str):
                import json as _json
                try:
                    current = _json.loads(current)
                except Exception:
                    current = {}
            merged = {**current, **options}
            await self.db.conn.execute(
                "UPDATE collection_field SET options = $1 WHERE collection_id = $2 AND name = $3",
                json.dumps(merged),
                collection.id,
                field_name,
            )
            field.options = merged
            await self._sync_composite_unique(collection)
        return field

    async def _sync_composite_unique(self, collection: Collection) -> None:
        """Rebuild composite-unique indexes from field options.composite_unique.
        Index name: uq_<table>_<sorted field join> (hash-suffixed if > 60 chars).
        """
        rows = await self.db.conn.fetch(
            "SELECT name, options FROM collection_field WHERE collection_id = $1",
            collection.id,
        )
        valid = {r["name"] for r in rows}
        targets: dict[str, list[str]] = {}
        for r in rows:
            opts = r["options"] or {}
            if isinstance(opts, str):
                try:
                    opts = json.loads(opts)
                except Exception:
                    opts = {}
            fields = opts.get("composite_unique") or []
            if isinstance(fields, str):
                fields = [f.strip() for f in fields.split(",") if f.strip()]
            if not isinstance(fields, list):
                continue
            cleaned = [str(f).strip() for f in fields if str(f).strip() in valid]
            if len(cleaned) < 2:
                continue
            key = "_".join(sorted(cleaned))
            name = f"uq_{collection.physical_table}_{key}"
            if len(name) > 60:  # PG identifier cap is 63
                import hashlib
                name = f"uq_{collection.physical_table}_{hashlib.sha1(key.encode()).hexdigest()[:10]}"
            targets[name] = cleaned
        existing = await self.db.conn.fetch(
            "SELECT indexname FROM pg_indexes WHERE tablename = $1 AND indexname LIKE 'uq\\_%'",
            collection.physical_table,
        )
        for ex in existing:
            if ex["indexname"] not in targets:
                await self.db.conn.execute(f'DROP INDEX IF EXISTS "{ex["indexname"]}"')
        for name, fields in targets.items():
            cols = ", ".join(f'"{f}"' for f in fields)
            await self.db.conn.execute(
                f'CREATE UNIQUE INDEX IF NOT EXISTS "{name}" '
                f'ON "{collection.physical_table}" ({cols}) WHERE account_id IS NOT NULL'
            )
    async def delete_collection(self, collection: Collection) -> int:
        """Two-phase delete, phase 1: soft-delete metadata, keep the table."""
        count = await self.db.conn.fetchval(
            f'SELECT count(*) FROM "{collection.physical_table}" '
            "WHERE account_id = $1",
            collection.account_id,
        )
        await self.db.conn.execute(
            "UPDATE collection SET is_deleted = TRUE, deleted_at = now() "
            "WHERE id = $1",
            collection.id,
        )
        return int(count or 0)

    async def finalize_collection_deletion(self, collection_id: str) -> None:
        """Two-phase delete, phase 2: drop the physical table + metadata."""
        row = await self.db.conn.fetchrow(
            "SELECT physical_table FROM collection WHERE id = $1", collection_id
        )
        if row is None:
            raise ValueError("collection not found")
        physical_table = row["physical_table"]
        async with self.db.conn.transaction():
            await self.db.conn.execute(f'DROP TABLE IF EXISTS "{physical_table}"')
            await self.db.conn.execute(
                "DELETE FROM collection_field WHERE collection_id = $1",
                collection_id,
            )
            await self.db.conn.execute(
                "DELETE FROM collection WHERE id = $1", collection_id
            )

    async def get_collection(
        self, account_id: str, collection_id: str
    ) -> Collection | None:
        """Fetch a collection scoped to an account (None if missing/other account)."""
        row = await self.db.conn.fetchrow(
            "SELECT * FROM collection WHERE id = $1 AND account_id = $2 "
            "AND NOT is_deleted",
            collection_id,
            account_id,
        )
        return _collection_from_row(row) if row else None

    async def get_collection_by_table(
        self, account_id: str, physical_table: str
    ) -> Collection | None:
        row = await self.db.conn.fetchrow(
            "SELECT * FROM collection WHERE physical_table = $1 "
            "AND account_id = $2 AND NOT is_deleted",
            physical_table,
            account_id,
        )
        return _collection_from_row(row) if row else None

    async def get_public_collection(self, collection_id: str) -> Collection | None:
        """Fetch a collection by id regardless of account (public reads)."""
        row = await self.db.conn.fetchrow(
            "SELECT * FROM collection WHERE id = $1 AND NOT is_deleted "
            "AND is_public",
            collection_id,
        )
        return _collection_from_row(row) if row else None

    async def get_collection_any(
        self, account_id: str, collection_id: str
    ) -> Collection | None:
        """Fetch a collection including soft-deleted rows (finalize path)."""
        row = await self.db.conn.fetchrow(
            "SELECT * FROM collection WHERE id = $1 AND account_id = $2",
            collection_id,
            account_id,
        )
        return _collection_from_row(row) if row else None

    async def list_collections(
        self, account_id: str, *, include_deleted: bool = False
    ) -> list[Collection]:
        rows = await self.db.conn.fetch(
            "SELECT * FROM collection WHERE account_id = $1"
            + ("" if include_deleted else " AND NOT is_deleted")
            + " ORDER BY created_at DESC",
            account_id,
        )
        return [_collection_from_row(row) for row in rows]

    async def list_fields(self, collection_id: str) -> list[CollectionField]:
        rows = await self.db.conn.fetch(
            "SELECT * FROM collection_field WHERE collection_id = $1 "
            "ORDER BY sort_order, created_at",
            collection_id,
        )
        return [_collection_field_from_row(row) for row in rows]

    async def _enable_rls(self, physical_table: str) -> None:
        """Enable row-level security on a dynamic table (defense-in-depth).

        Policy: rows are visible only when ``app.account_id`` (set per request
        by the record service) matches the row's account. When the GUC is
        unset (dev connections, migration tooling) the policy is permissive.
        """
        await self.db.conn.execute(
            f'ALTER TABLE "{physical_table}" ENABLE ROW LEVEL SECURITY'
        )
        # The app role owns the tables, and owners bypass RLS unless forced.
        await self.db.conn.execute(
            f'ALTER TABLE "{physical_table}" FORCE ROW LEVEL SECURITY'
        )
        await self.db.conn.execute(
            f'CREATE POLICY account_isolation ON "{physical_table}" USING ('
            "account_id = COALESCE("
            "NULLIF(current_setting('app.account_id', true), ''), account_id))"
        )

    def new_record_id(self) -> str:
        return str(ULID())
