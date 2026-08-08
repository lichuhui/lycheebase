"""Rule engine (PRD §M4): 5-operation rules + field visibility + PII masking.

Rules are JSON filter specs stored on ``collection_rule`` (one row per
collection). They compile to additive WHERE conditions through the query
engine's ``compile_filter``, extended with a ``macro`` node type that expands
to parameterized SQL fragments (builtin + stored SQL macros). Field
visibility lists and PII mask options are applied to read responses.
"""

from typing import Any

from iceaxe import DBConnection

from lycheebase.models import Collection
from lycheebase.services.macros import MacroContext, MacroEngine, MacroError
from lycheebase.services.masking import mask_value, should_mask
from lycheebase.services.filters import QueryError, compile_filter
from lycheebase.services.schema_engine import SchemaEngine

# 5 operations
OPERATIONS = ("list", "view", "create", "update", "delete")


class RuleDenied(QueryError):
    """A rule evaluated to deny (access forbidden)."""


def _parse_fields(spec: str) -> set[str] | None:
    """Parse a field visibility/allowlist spec; None means unrestricted."""
    if not spec or spec.strip() == "*":
        return None
    return {name.strip() for name in spec.split(",") if name.strip()}


async def compile_rule_filter(
    rule: Any,
    field_types: dict[str, str],
    params: list[Any],
    context: MacroContext,
    macro_engine: MacroEngine,
) -> str | None:
    """Compile a rule spec to SQL; None when the rule is unrestricted.

    Raises RuleDenied when a macro expands to deny (unknown macro, unauthenticated
    user in a user-dependent macro, unsafe SQL macro body).
    """
    if rule is None or rule == "" or rule == {}:
        return None

    async def _compile(node: Any) -> str:
        if not isinstance(node, dict):
            raise QueryError("rule node must be an object")
        op = node.get("op", "and")
        children = node.get("children")
        if op == "macro":
            return await _compile_macro(node)
        if op in ("and", "or") or children is not None:
            if not isinstance(children, list) or not children:
                raise QueryError(f"{op} rule requires a non-empty 'children' list")
            compiled = [await _compile(c) for c in children]
            joined = " AND ".join(compiled) if op == "and" else " OR ".join(compiled)
            return f"({joined})"
        # standard filter node (field/op/value) via the query engine
        compiled = compile_filter(node, field_types, params)
        if compiled is None:
            raise QueryError("filter failed to compile")
        return compiled

    async def _compile_macro(node: dict) -> str:
        name = node.get("name")
        args = node.get("args", [])
        if not isinstance(name, str):
            raise QueryError("macro node requires a 'name'")
        try:
            return await macro_engine.compile(name, args, context, params)
        except MacroError as exc:
            raise RuleDenied(str(exc)) from exc

    async def _compile_root(node: Any) -> str:
        return await _compile(node)

    try:
        return await _compile_root(rule)
    except MacroError as exc:
        raise RuleDenied(str(exc)) from exc


class RuleService:
    """Loads collection rules and applies them to record operations."""

    def __init__(self, db: DBConnection) -> None:
        self.db = db
        self.engine = SchemaEngine(db)

    async def get_rules(self, collection_id: str) -> dict[str, Any] | None:
        """Raw rule row as a dict (or defaults when the row is missing)."""
        row = await self.db.conn.fetchrow(
            "SELECT * FROM collection_rule WHERE collection_id = $1",
            collection_id,
        )
        if row is None:
            return None

        def _decode(value: Any) -> Any:
            import json

            if isinstance(value, str):
                try:
                    return json.loads(value)
                except json.JSONDecodeError:
                    return value
            return value

        return {
            "list_rule": _decode(row["list_rule"]),
            "view_rule": _decode(row["view_rule"]),
            "create_rule": _decode(row["create_rule"]),
            "update_rule": _decode(row["update_rule"]),
            "delete_rule": _decode(row["delete_rule"]),
            "list_fields": row["list_fields"],
            "view_fields": row["view_fields"],
            "create_fields": row["create_fields"],
            "update_fields": row["update_fields"],
        }

    async def upsert_rules(self, collection_id: str, rules: dict[str, Any]) -> None:
        """Create or update the rule row for a collection."""
        columns = {
            f"{op}_rule": rules.get(f"{op}_rule")
            for op in OPERATIONS
        }
        # delete has no field visibility list (snackbase parity)
        field_ops = ("list", "view", "create", "update")
        columns.update(
            {f"{op}_fields": rules.get(f"{op}_fields", "*") for op in field_ops}
        )
        def _encode(value: Any) -> Any:
            # asyncpg jsonb codecs expect pre-serialized strings
            import json

            return json.dumps(value) if isinstance(value, (dict, list)) else value

        existing = await self.db.conn.fetchval(
            "SELECT id FROM collection_rule WHERE collection_id = $1",
            collection_id,
        )
        values = [_encode(v) for v in columns.values()]

        def _column_sql(name: str, index: int) -> str:
            # *_rule columns are jsonb; *_fields are text; $1 is the WHERE key
            cast = "::jsonb" if name.endswith("_rule") else ""
            return f"{name} = ${index + 2}{cast}"

        if existing:
            sets = ", ".join(
                _column_sql(col, i) for i, col in enumerate(columns)
            )
            await self.db.conn.execute(
                f"UPDATE collection_rule SET {sets}, updated_at = now() "
                "WHERE collection_id = $1",
                collection_id,
                *values,
            )
        else:
            from ulid import ULID

            values = [str(ULID()), collection_id, *[_encode(v) for v in columns.values()]]
            insert_columns = [*columns]
            inserts = ["$1", "$2"]
            inserts += [
                f"${i + 3}{'::jsonb' if col.endswith('_rule') else ''}"
                for i, col in enumerate(insert_columns)
            ]
            await self.db.conn.execute(
                f"INSERT INTO collection_rule (id, collection_id, "
                f"{', '.join(insert_columns)}, created_at, updated_at) "
                f"VALUES ({', '.join(inserts)}, now(), now())",
                *values,
            )

    # -- compile-time helpers ---------------------------------------------

    async def operation_condition(
        self,
        *,
        collection: Collection,
        operation: str,
        field_types: dict[str, str],
        params: list[Any],
        context: MacroContext,
    ) -> str | None:
        """Compile the rule for ``operation`` into a WHERE fragment (or None)."""
        rules = await self.get_rules(collection.id)
        if not rules:
            return None
        engine = MacroEngine(self.db, account_id=context.account_id)
        return await compile_rule_filter(
            rules.get(f"{operation}_rule"),
            field_types,
            params,
            context,
            engine,
        )

    async def field_visibility(
        self, collection_id: str, operation: str
    ) -> set[str] | None:
        """Visible/allowed field set for an operation; None = unrestricted."""
        rules = await self.get_rules(collection_id)
        if not rules:
            return None
        return _parse_fields(rules.get(f"{operation}_fields") or "*")

    # -- response shaping --------------------------------------------------

    async def apply_read_rules(
        self,
        collection: Collection,
        operation: str,
        records: list[dict[str, Any]],
        context: MacroContext,
    ) -> list[dict[str, Any]]:
        """Apply field visibility + PII masking to decoded records.

        Returns the shaped records (visibility applied in place when the
        records are a fresh decode; callers must not reuse them elsewhere).
        """
        visible = await self.field_visibility(collection.id, operation)
        do_mask = should_mask(context.groups or [])
        masks: dict[str, str] = {}
        if do_mask:
            options = await self._field_options(collection.id)
            masks = {
                name: opts["mask"]
                for name, opts in options.items()
                if opts.get("mask")
            }
        shaped: list[dict[str, Any]] = []
        for record in records:
            if visible is not None:
                # The primary key is never masked — clients need it to address rows.
                record = {k: v for k, v in record.items() if k == "id" or k in visible}
            if masks:
                record = {
                    k: mask_value(v, masks[k]) if k in masks else v
                    for k, v in record.items()
                }
            shaped.append(record)
        return shaped

    async def _field_options(self, collection_id: str) -> dict[str, dict]:
        rows = await self.db.conn.fetch(
            "SELECT name, options FROM collection_field WHERE collection_id = $1",
            collection_id,
        )
        result: dict[str, dict] = {}
        for row in rows:
            options = row["options"]
            if isinstance(options, str):
                import json

                try:
                    options = json.loads(options)
                except json.JSONDecodeError:
                    options = None
            result[row["name"]] = options or {}
        return result
