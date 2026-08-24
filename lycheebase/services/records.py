"""Query engine + record service for dynamic collections (PRD §4.3, M3 数据面).

Filters compile from a JSON filter spec to parameterized SQL WHERE clauses
over the raw asyncpg connection; column names are whitelisted against the
collection's field metadata, values validated per field type. Cursor
pagination exploits ULID time-ordering (``order by id``), aggregation compiles
to ``func``-style SQL (count/sum/avg/min/max + group by + having).
"""

import json
import re
from typing import Any, Sequence

from asyncpg import Range
from iceaxe import DBConnection
from ulid import ULID

from lycheebase.services.audit import write_audit
from lycheebase.services.automation import enqueue_webhooks, fire_record_hooks
from lycheebase.services.events import publish_async as publish_event
from lycheebase.services.macros import MacroContext
from lycheebase.services.rules import RuleDenied, RuleService
from lycheebase.services.types import get_field_type, validate_value

from lycheebase.services.filters import QueryError, compile_filter  # noqa: F401

# Allowed aggregate functions
_AGGREGATES = ("count", "sum", "avg", "min", "max")

def _link_table(opts: dict) -> str:
    """多对多中间表名（options.link_table，默认统一 reference_link）。"""
    name = opts.get("link_table") or "reference_link"
    if not re.fullmatch(r"[a-z_][a-z0-9_]*", str(name)):
        raise QueryError(f"invalid link_table name: {name!r}")
    return str(name)


def parse_opts(raw):
    """collection_field.options jsonb → dict（asyncpg 可能返回 dict 或 str）"""
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except Exception:
            return {}
    return {}


class RecordService:
    """CRUD + query over dynamic collection tables, account-scoped."""

    def __init__(self, db: DBConnection) -> None:
        self.db = db

    async def field_types(self, collection_id: str) -> dict[str, str]:
        """Column name -> field type map for a collection."""
        rows = await self.db.conn.fetch(
            "SELECT name, field_type FROM collection_field WHERE collection_id = $1",
            collection_id,
        )
        return {row["name"]: row["field_type"] for row in rows}

    async def field_options(self, collection_id: str) -> dict[str, dict]:
        """Column name -> options map (reference targets etc.)."""
        rows = await self.db.conn.fetch(
            "SELECT name, options FROM collection_field WHERE collection_id = $1",
            collection_id,
        )
        result: dict[str, dict] = {}
        for row in rows:
            options = row["options"]
            if isinstance(options, str):
                try:
                    options = json.loads(options)
                except json.JSONDecodeError:
                    options = None
            result[row["name"]] = options or {}
        return result

    async def field_meta(self, collection_id: str) -> dict[str, dict]:
        """Column name -> {max_length, pattern} for varchar validation."""
        rows = await self.db.conn.fetch(
            "SELECT name, field_type, options FROM collection_field WHERE collection_id = $1",
            collection_id,
        )
        meta: dict[str, dict] = {}
        for row in rows:
            if row["field_type"] != "varchar":
                continue
            opts = row["options"] or {}
            if isinstance(opts, str):
                try:
                    opts = json.loads(opts)
                except json.JSONDecodeError:
                    opts = {}
            meta[row["name"]] = {
                "max_length": int(opts["max_length"]) if opts.get("max_length") else 255,
                "pattern": opts.get("pattern"),
            }
        return meta
        return result

    async def computed_fields(self, collection_id: str) -> dict[str, str]:
        """Computed field name -> validated SQL expression map."""
        rows = await self.db.conn.fetch(
            "SELECT name, options FROM collection_field "
            "WHERE collection_id = $1 AND field_type = 'computed'",
            collection_id,
        )
        result: dict[str, str] = {}
        for row in rows:
            options = row["options"]
            if isinstance(options, str):
                try:
                    options = json.loads(options)
                except json.JSONDecodeError:
                    options = None
            expression = (options or {}).get("expression")
            if isinstance(expression, str):
                result[row["name"]] = expression
        return result

    async def all_field_types(self, collection_id: str) -> dict[str, str]:
        return {
            "id": "text",
            "account_id": "reference",
            "created_by": "reference",
            "created_at": "datetime",
            "updated_at": "datetime",
            "updated_by": "reference",
            **(await self.field_types(collection_id)),
        }

    async def _row_to_dict(
        self, row: Any, field_types: dict[str, str]
    ) -> dict[str, Any]:
        """Decode a raw row into JSON-friendly values (jsonb -> objects, iso datetimes)."""
        result: dict[str, Any] = dict(row)
        for key, value in result.items():
            if value is None:
                continue
            field_type = field_types.get(key)
            if field_type in ("json", "jsonb", "file") and isinstance(value, str):
                try:
                    result[key] = json.loads(value)
                except json.JSONDecodeError:
                    pass
            elif field_type in ("datetime", "date") and hasattr(value, "isoformat"):
                result[key] = value.isoformat()
            elif field_type == "bit":
                # asyncpg returns a BitString wrapper; expose as a plain string
                result[key] = (
                    value.as_string().replace(" ", "")
                    if hasattr(value, "as_string")
                    else str(value)
                )
            elif isinstance(value, Range):
                # range types return asyncpg Range; serialize back to "[a,b)"
                result[key] = str(value)
        return result

    @staticmethod
    def _substitute_computed(fragment: str, computed: dict[str, str]) -> str:
        """Replace quoted computed field refs with their validated expressions."""
        for name, expression in computed.items():
            fragment = fragment.replace(f'"{name}"', f"({expression})")
        return fragment

    async def _set_account_context(self, account_id: str) -> None:
        """Set the RLS session GUC (defense-in-depth on dynamic tables)."""
        await self.db.conn.execute(
            "SELECT set_config('app.account_id', $1, false)", account_id
        )

    async def _rule_condition(
        self,
        collection: Any,
        operation: str,
        field_types: dict[str, str],
        params: list[Any],
        context: MacroContext | None,
    ) -> str | None:
        """Compile the operation rule into a WHERE fragment (None = open)."""
        if context is None:
            return None
        return await RuleService(self.db).operation_condition(
            collection=collection,
            operation=operation,
            field_types=field_types,
            params=params,
            context=context,
        )

    # -- read --------------------------------------------------------------

    async def list_records(
        self,
        *,
        collection: Any,
        account_id: str,
        ids: list[str] | None = None,
        filters: Any = None,
        order_by: str = "id",
        order: str = "asc",
        limit: int = 50,
        cursor: str | None = None,
        expand: list[str] | None = None,
        scoped: bool = True,
        viewer: MacroContext | None = None,
    ) -> tuple[list[dict[str, Any]], str | None]:
        """List records with filters + ULID cursor pagination.

        Returns (records, next_cursor). ``next_cursor`` is None when no more
        rows remain. Queries ``limit + 1`` rows to detect the tail.
        ``expand`` resolves reference fields in batch (no N+1); ``scoped``
        skips the account filter (public collections).
        """
        if limit < 1 or limit > 1000:
            raise QueryError("limit must be between 1 and 1000")
        if order not in ("asc", "desc"):
            raise QueryError("order must be 'asc' or 'desc'")
        field_types = await self.all_field_types(collection.id)
        if order_by not in field_types:
            raise QueryError(f"unknown order_by field {order_by!r}")

        if scoped:
            await self._set_account_context(account_id)
        computed = await self.computed_fields(collection.id)
        params: list[Any] = []
        where: list[str] = []
        if scoped:
            params.append(account_id)
            where.append('"account_id" = $1')
        rule_condition = await self._rule_condition(
            collection, "list", field_types, params, viewer
        )
        if rule_condition:
            where.append(rule_condition)
        if filters:
            where.append(compile_filter(filters, field_types, params))
        if ids:
            params.append(list(ids))
            where.append(f'"id" = ANY(${len(params)})')
        if cursor:
            operator = ">" if order == "asc" else "<"
            params.append(cursor)
            where.append(f'"id" {operator} ${len(params)}')

        params.append(limit + 1)
        where_sql = f"WHERE {' AND '.join(where)} " if where else ""
        select_extra = ", ".join(
            f'({expression}) AS "{name}"' for name, expression in computed.items()
        )
        order_sql = f'"{order_by}"'
        if computed:
            where_sql = self._substitute_computed(where_sql, computed)
            order_sql = self._substitute_computed(order_sql, computed)
        sql = (
            f'SELECT *{", " + select_extra if select_extra else ""} '
            f'FROM "{collection.physical_table}" '
            f"{where_sql}"
            f"ORDER BY {order_sql} {order.upper()} "
            f"LIMIT ${len(params)}"
        )
        rows = await self.db.conn.fetch(sql, *params)

        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = rows[-1]["id"] if (has_more and rows) else None
        decoded = [await self._row_to_dict(row, field_types) for row in rows]
        if expand:
            await self._expand_references(
                collection, decoded, field_types, expand, account_id
            )
        if viewer is not None:
            decoded = await RuleService(self.db).apply_read_rules(
                collection, "list", decoded, viewer
            )
        return decoded, next_cursor

    async def get_record(
        self,
        *,
        collection: Any,
        account_id: str,
        record_id: str,
        expand: list[str] | None = None,
        scoped: bool = True,
        viewer: MacroContext | None = None,
    ) -> dict[str, Any] | None:
        field_types = await self.all_field_types(collection.id)
        computed = await self.computed_fields(collection.id)
        params: list[Any] = []
        if scoped:
            await self._set_account_context(account_id)
            params.extend([record_id, account_id])
        else:
            params.append(record_id)
        view_rule = await self._rule_condition(
            collection, "view", field_types, params, viewer
        )
        if view_rule and computed:
            view_rule = self._substitute_computed(view_rule, computed)
        select_extra = ", ".join(
            f'({expression}) AS "{name}"' for name, expression in computed.items()
        )
        if scoped:
            sql = (
                f'SELECT *{", " + select_extra if select_extra else ""} '
                f'FROM "{collection.physical_table}" '
                "WHERE id = $1 AND account_id = $2"
                + (f" AND {view_rule}" if view_rule else "")
            )
            row = await self.db.conn.fetchrow(sql, *params)
        else:
            sql = (
                f'SELECT *{", " + select_extra if select_extra else ""} '
                f'FROM "{collection.physical_table}" WHERE id = $1'
                + (f" AND {view_rule}" if view_rule else "")
            )
            row = await self.db.conn.fetchrow(sql, *params)
        if row is None:
            return None
        decoded = await self._row_to_dict(row, field_types)
        if expand:
            await self._expand_references(
                collection, [decoded], field_types, expand, account_id
            )
        if viewer is not None:
            decoded = (await RuleService(self.db).apply_read_rules(
                collection, "view", [decoded], viewer
            ))[0]
        return decoded

    # -- write -------------------------------------------------------------

    async def _validate_record_data(
        self,
        field_types: dict[str, str],
        data: dict[str, Any],
        meta: dict[str, dict] | None = None,
    ) -> dict[str, Any]:
        """Validate/normalize write values; rejects unknown columns."""
        unknown = set(data) - set(field_types)
        if unknown:
            raise QueryError(f"unknown fields: {sorted(unknown)}")
        computed = {name for name, ftype in field_types.items() if ftype == "computed"}
        if set(data) & computed:
            raise QueryError(
                f"cannot write to computed fields: {sorted(set(data) & computed)}"
            )
        normalized: dict[str, Any] = {}
        for name, value in data.items():
            if value is None:
                normalized[name] = None
                continue
            ftype = field_types[name]
            normalized[name] = validate_value(ftype, value)
            if ftype == "varchar" and isinstance(value, str) and meta:
                m = meta.get(name) or {}
                max_length = m.get("max_length")
                if max_length and len(value) > max_length:
                    raise QueryError(
                        f"field {name!r}: exceeds max length {max_length}"
                    )
                pattern = m.get("pattern")
                if pattern:
                    import re

                    if not re.fullmatch(pattern, value):
                        raise QueryError(
                            f"field {name!r}: does not match pattern {pattern!r}"
                        )
        return normalized
    async def _validate_reference_targets(
        self,
        field_types: dict[str, str],
        options: dict[str, dict],
        values: dict[str, Any],
        m2m: dict[str, list[str]],
        account_id: str,
        ) -> None:
            """reference 值必须指向真实存在的目标记录（单对多物理列 + 多对多中间表）。"""
            refs: dict[str, list[str]] = {}
            for name, v in values.items():
                if v is None or field_types.get(name) != "reference":
                    continue
                if isinstance(v, str) and v.startswith("["):
                    try:
                        refs[name] = json.loads(v)
                    except (ValueError, TypeError):
                        refs[name] = [v]
                else:
                    refs[name] = [v]
            refs.update(m2m)
            for name, ids in refs.items():
                if not ids:
                    continue
                target_name = options.get(name, {}).get("collection")
                if not isinstance(target_name, str):
                    continue
                target = await self.db.conn.fetchrow(
                    "SELECT id, physical_table, account_id FROM collection WHERE name = $1 AND NOT is_deleted",
                    target_name,
                )
                if target is None:
                    continue
                for tid in ids:
                    row = await self.db.conn.fetchrow(
                        f'SELECT 1 FROM "{target["physical_table"]}" WHERE id = $1 AND account_id = $2',
                        tid,
                        account_id,
                    )
                    if row is None:
                        raise QueryError(f"reference field {name!r}: target record not found: {tid}")



    async def create_record(
        self,
        *,
        collection: Any,
        account_id: str,
        created_by: str,
        data: dict[str, Any],
        viewer: MacroContext | None = None,
    ) -> dict[str, Any]:
        await self._set_account_context(account_id)
        field_types = await self.field_types(collection.id)
        await self._check_write_fields(collection, "create", data, viewer)
        meta = await self.field_meta(collection.id)
        normalized = await self._validate_record_data(field_types, data, meta)
        options = await self.field_options(collection.id)
        # 多对多引用：无物理列，拦截转写 reference_link 中间表
        m2m: dict[str, list[str]] = {}
        for name in list(normalized):
            if field_types[name] == "reference" and options.get(name, {}).get("relation") == "many_to_many":
                val = normalized.pop(name)
                if isinstance(val, str):
                    try:
                        val = json.loads(val)
                    except (ValueError, TypeError):
                        val = [val]
                m2m[name] = [v for v in (val or []) if v]
        await self._validate_reference_targets(field_types, options, normalized, m2m, account_id)
        record_id = str(ULID())
        insert_data: dict[str, Any] = {
            "id": record_id,
            "account_id": account_id,
            "created_by": created_by,
            "updated_by": created_by,
            **normalized,
        }
        columns: list[str] = []
        placeholders: list[str] = []
        params: list[Any] = []
        for name, value in insert_data.items():
            columns.append(f'"{name}"')
            params.append(value)
            field_type = field_types.get(name) or "text"
            placeholders.append(f"${len(params)}{get_field_type(field_type).cast}")

        sql = (
            f'INSERT INTO "{collection.physical_table}" '
            f"({', '.join(columns)}) VALUES ({', '.join(placeholders)})"
        )
        await self.db.conn.execute(sql, *params)
        if m2m:
            await self._write_links(collection, record_id, account_id, created_by, m2m, options)
        await self._verify_create_rule(collection, record_id, account_id, viewer)
        record = await self.get_record(
            collection=collection,
            account_id=account_id,
            record_id=record_id,
            viewer=viewer,
        )
        await write_audit(
            self.db,
            account_id=account_id,
            user_id=created_by,
            action="create",
            collection_name=collection.name,
            collection_id=collection.id,
            record_id=record_id,
            payload=normalized,
        )
        await self._fire_automation(
            collection, account_id, "create", record_id, normalized, created_by
        )
        await publish_event("create", collection.name, record_id, account_id, normalized)
        return record or {}

    async def create_records(
        self,
        *,
        collection: Any,
        account_id: str,
        created_by: str,
        records: list[dict[str, Any]],
        viewer: MacroContext | None = None,
    ) -> list[dict[str, Any]]:
        """Batch insert; a single multi-row INSERT with per-type casts."""
        if not records:
            return []
        await self._set_account_context(account_id)
        field_types = await self.field_types(collection.id)
        normalized_all = []
        for data in records:
            await self._check_write_fields(collection, "create", data, viewer)
            normalized_all.append(
                await self._validate_record_data(
            field_types, data, await self.field_meta(collection.id)
        )
            )

        columns = ["id", "account_id", "created_by", "updated_by"]
        for normalized in normalized_all:
            for name in normalized:
                if name not in columns:
                    columns.append(name)
        placeholders: list[str] = []
        params: list[Any] = []
        for normalized in normalized_all:
            insert_data = {
                "id": str(ULID()),
                "account_id": account_id,
                "created_by": created_by,
                "updated_by": created_by,
                **normalized,
            }
            row_values: list[str] = []
            for name in columns:
                params.append(insert_data[name])
                field_type = field_types.get(name) or "text"
                row_values.append(f"${len(params)}{get_field_type(field_type).cast}")
            placeholders.append(f"({', '.join(row_values)})")

        sql = (
            f'INSERT INTO "{collection.physical_table}" '
            f"({', '.join(f'\"{c}\"' for c in columns)}) "
            f"VALUES {', '.join(placeholders)}"
        )
        await self.db.conn.execute(sql, *params)
        # fetch back by the inserted ULIDs (id order == insert order)
        ids = params[:: len(columns)]
        for insert_id in ids:
            await self._verify_create_rule(collection, insert_id, account_id, viewer)
            await write_audit(
                self.db,
                account_id=account_id,
                user_id=created_by,
                action="create",
                collection_name=collection.name,
                collection_id=collection.id,
                record_id=insert_id,
                payload=normalized_all[ids.index(insert_id)],
            )
        rows = await self.db.conn.fetch(
            f'SELECT * FROM "{collection.physical_table}" WHERE id = ANY($1)',
            ids,
        )
        by_id = {row["id"]: row for row in rows}
        decoded = [
            await self._row_to_dict(by_id[insert_id], field_types)
            for insert_id in ids
            if insert_id in by_id
        ]
        if viewer is not None:
            decoded = await RuleService(self.db).apply_read_rules(
                collection, "list", decoded, viewer
            )
        return decoded

    async def update_record(
        self,
        *,
        collection: Any,
        account_id: str,
        record_id: str,
        data: dict[str, Any],
        viewer: MacroContext | None = None,
    ) -> dict[str, Any] | None:
        if not data:
            raise QueryError("no fields to update")
        await self._set_account_context(account_id)
        field_types = await self.field_types(collection.id)
        await self._check_write_fields(collection, "update", data, viewer)
        meta = await self.field_meta(collection.id)
        normalized = await self._validate_record_data(field_types, data, meta)
        options = await self.field_options(collection.id)
        m2m: dict[str, list[str]] = {}
        for name in list(normalized):
            if field_types[name] == "reference" and options.get(name, {}).get("relation") == "many_to_many":
                val = normalized.pop(name)
                if isinstance(val, str):
                    try:
                        val = json.loads(val)
                    except (ValueError, TypeError):
                        val = [val]
                m2m[name] = [v for v in (val or []) if v]
        await self._validate_reference_targets(field_types, options, normalized, m2m, account_id)
        sets: list[str] = []
        params: list[Any] = []
        for name, value in normalized.items():
            params.append(value)
            definition = get_field_type(field_types[name])
            sets.append(f'"{name}" = ${len(params)}{definition.cast}')
        params.append((viewer.user_id if viewer else "") or "")
        sets.append(f'"updated_by" = ${len(params)}')
        params.append(record_id)
        params.append(account_id)
        sets.append("updated_at = now()")
        rule_params: list[Any] = [record_id, account_id]
        update_rule = await self._rule_condition(
            collection,
            "update",
            {**field_types, "id": "text", "account_id": "text"},
            rule_params,
            viewer,
        )
        if update_rule:
            computed = await self.computed_fields(collection.id)
            if computed:
                update_rule = self._substitute_computed(update_rule, computed)
            if not await self._row_matches_rule(
                collection,
                record_id,
                account_id,
                update_rule,
                rule_params,
            ):
                raise RuleDenied("update denied by collection rule")
        if m2m:
            await self._clear_links(collection.id, record_id, list(m2m), options)
            await self._write_links(collection, record_id, account_id, (viewer.user_id or account_id) if viewer else account_id, m2m, options)
        if not sets:
            # 仅多对多字段变更：无物理列 UPDATE
            record = await self.get_record(
                collection=collection,
                account_id=account_id,
                record_id=record_id,
                viewer=viewer,
            )
            return record or None
        sql = (
            f'UPDATE "{collection.physical_table}" SET {", ".join(sets)} '
            f"WHERE id = ${len(params) - 1} AND account_id = ${len(params)}"
        )
        result = await self.db.conn.execute(sql, *params)
        if "UPDATE 0" in (result or ""):
            return None
        record = await self.get_record(
            collection=collection,
            account_id=account_id,
            record_id=record_id,
            viewer=viewer,
        )
        await write_audit(
            self.db,
            account_id=account_id,
            user_id=(viewer.user_id or account_id) if viewer else account_id,
            action="update",
            collection_name=collection.name,
            collection_id=collection.id,
            record_id=record_id,
            payload=normalized,
        )
        await self._fire_automation(
            collection,
            account_id,
            "update",
            record_id,
            normalized,
            (viewer.user_id or "") if viewer else "",
        )
        await publish_event("update", collection.name, record_id, account_id, normalized)
        return record

    async def delete_record(
        self,
        *,
        collection: Any,
        account_id: str,
        record_id: str,
        viewer: MacroContext | None = None,
    ) -> bool:
        await self._set_account_context(account_id)
        check_params: list[Any] = [record_id, account_id]
        delete_rule = await self._rule_condition(
            collection,
            "delete",
            await self.all_field_types(collection.id),
            check_params,
            viewer,
        )
        if delete_rule:
            if not await self._row_matches_rule(
                collection,
                record_id,
                account_id,
                delete_rule,
                check_params,
            ):
                raise RuleDenied("delete denied by collection rule")
        await self._apply_delete_behavior(collection, record_id, account_id, viewer)
        sql = (
            f'DELETE FROM "{collection.physical_table}" '
            "WHERE id = $1 AND account_id = $2"
        )
        result = await self.db.conn.execute(sql, *[record_id, account_id])
        deleted = "DELETE 1" in (result or "")
        if deleted:
            await self._cleanup_links(collection.id, record_id, account_id)
            await write_audit(
                self.db,
                account_id=account_id,
                user_id=(viewer.user_id or account_id) if viewer else account_id,
                action="delete",
                collection_name=collection.name,
                collection_id=collection.id,
                record_id=record_id,
                payload=None,
            )
            await self._fire_automation(
                collection,
                account_id,
                "delete",
                record_id,
                {},
                (viewer.user_id or "") if viewer else "",
            )
            await publish_event("delete", collection.name, record_id, account_id, {})
        return deleted

    async def delete_records(
        self,
        *,
        collection: Any,
        account_id: str,
        record_ids: list[str],
        viewer: MacroContext | None = None,
    ) -> int:
        """Batch delete; returns the number of deleted rows.

        ponytail: batch delete skips per-row rule verification (delete_rule is
        enforced on single delete); add when batch rule enforcement matters.
        """
        if not record_ids:
            return 0
        await self._set_account_context(account_id)
        for rid in record_ids:
            await self._apply_delete_behavior(collection, rid, account_id, viewer)
        result = await self.db.conn.execute(
            f'DELETE FROM "{collection.physical_table}" '
            "WHERE id = ANY($1) AND account_id = $2",
            record_ids,
            account_id,
        )
        count = 0
        if isinstance(result, str) and result.startswith("DELETE "):
            count = int(result.split()[1])
        if count:
            await self._cleanup_links(collection.id, record_ids, account_id)
            for record_id in record_ids:
                await write_audit(
                    self.db,
                    account_id=account_id,
                    user_id=(viewer.user_id or account_id) if viewer else account_id,
                    action="delete",
                    collection_name=collection.name,
                    collection_id=collection.id,
                    record_id=record_id,
                    payload=None,
                )
        return count
    async def _referencing_fields(self, collection_name: str) -> list[dict]:
        """所有指向本集合的 reference 字段（单对多物理列 + 多对多中间表）。"""
        rows = await self.db.conn.fetch(
            "SELECT cf.collection_id, cf.name, cf.options, cf.field_type, c.physical_table, c.name AS collection_name "
            "FROM collection_field cf JOIN collection c ON c.id = cf.collection_id "
            "WHERE cf.field_type = 'reference' AND cf.options->>'collection' = $1 AND NOT c.is_deleted",
            collection_name,
        )
        out: list[dict] = []
        for r in rows:
            opts = parse_opts(r["options"])
            out.append({
                "collection_id": r["collection_id"],
                "field": r["name"],
                "field_type": r["field_type"],
                "physical_table": r["physical_table"],
                "collection_name": r["collection_name"],
                "relation": opts.get("relation"),
                "on_delete": opts.get("on_delete", "RESTRICT"),
                "link_table": _link_table(opts),
            })
        return out

    async def _apply_delete_behavior(self, collection: Any, record_id: str, account_id: str, viewer: Any) -> None:
        """删除记录前按引用字段 on_delete 处理（RESTRICT 拒绝 / CASCADE 级联删 / SET_NULL 置空）。
        ponytail: CASCADE 只级联一层（被删记录自身的引用不做递归）；环引用场景需升级。"""
        for ref in await self._referencing_fields(collection.name):
            if ref["relation"] == "many_to_many":
                links = await self.db.conn.fetch(
                    "SELECT source_record_id FROM {t} WHERE target_collection_id = $1 AND target_record_id = $2".format(t=ref["link_table"]),
                    collection.id,
                    record_id,
                )
                if not links:
                    continue
                if ref["on_delete"] == "RESTRICT":
                    raise QueryError(
                        f"cannot delete record: referenced by {ref['collection_name']}.{ref['field']} (RESTRICT)"
                    )
                if ref["on_delete"] == "CASCADE":
                    src_ids = [l["source_record_id"] for l in links]
                    await self.db.conn.execute(
                        f'DELETE FROM "{ref["physical_table"]}" WHERE id = ANY($1) AND account_id = $2',
                        src_ids,
                        account_id,
                    )
                    await self.db.conn.execute(
                        "DELETE FROM {t} WHERE source_collection_id = $1 AND source_record_id = ANY($2)".format(t=ref["link_table"]),
                        ref["collection_id"],
                        src_ids,
                    )
                else:  # SET_NULL
                    await self.db.conn.execute(
                        "DELETE FROM {t} WHERE target_collection_id = $1 AND target_record_id = $2".format(t=ref["link_table"]),
                        collection.id,
                        record_id,
                    )
                continue
            # 单对多/单对单：物理列引用
            count_row = await self.db.conn.fetchrow(
                f'SELECT count(*) AS n FROM "{ref["physical_table"]}" WHERE "{ref["field"]}" = $1 AND account_id = $2',
                record_id,
                account_id,
            )
            n = int(count_row["n"]) if count_row and count_row["n"] else 0
            if not n:
                continue
            if ref["on_delete"] == "RESTRICT":
                raise QueryError(
                    f"cannot delete record: referenced by {ref['collection_name']}.{ref['field']} (RESTRICT)"
                )
            if ref["on_delete"] == "CASCADE":
                await self.db.conn.execute(
                    f'DELETE FROM "{ref["physical_table"]}" WHERE "{ref["field"]}" = $1 AND account_id = $2',
                    record_id,
                    account_id,
                )
            else:  # SET_NULL
                await self.db.conn.execute(
                    f'UPDATE "{ref["physical_table"]}" SET "{ref["field"]}" = NULL WHERE "{ref["field"]}" = $1 AND account_id = $2',
                    record_id,
                    account_id,
                )

    async def _cleanup_links(self, collection_id: str, record_ids: str | list[str], account_id: str) -> None:
        """删除记录后清理所有多对多链接（源/目标侧，含自定义 link_table）。"""
        rows = await self.db.conn.fetch(
            "SELECT options FROM collection_field WHERE collection_id = $1 AND field_type = 'reference'",
            collection_id,
        )
        tables: set[str] = set()
        for r in rows:
            opts = parse_opts(r["options"])
            if opts.get("relation") == "many_to_many":
                tables.add(_link_table(opts))
        for tbl in tables:
            if isinstance(record_ids, str):
                await self.db.conn.execute(
                    "DELETE FROM {t} WHERE (source_collection_id = $1 AND source_record_id = $2) OR (target_collection_id = $1 AND target_record_id = $2)".format(t=tbl),
                    collection_id,
                    record_ids,
                )
            else:
                await self.db.conn.execute(
                    "DELETE FROM {t} WHERE (source_collection_id = $1 AND source_record_id = ANY($2)) OR (target_collection_id = $1 AND target_record_id = ANY($2))".format(t=tbl),
                    collection_id,
                    record_ids,
                )

    async def _clear_links(self, collection_id: str, record_id: str, fields: list[str], options: dict[str, dict] | None = None) -> None:
        """删除某记录指定字段的多对多引用（update 前清旧）。"""
        if not fields:
            return
        opts = options or {}
        tables: dict[str, list[str]] = {}
        for fn in fields:
            tables.setdefault(_link_table(opts.get(fn, {})), []).append(fn)
        for tbl, fns in tables.items():
            await self.db.conn.execute(
                "DELETE FROM {t} WHERE source_collection_id = $1 AND source_record_id = $2 AND field_name = ANY($3)".format(t=tbl),
                collection_id,
                record_id,
                fns,
            )

    async def _write_links(
        self,
        collection: Any,
        record_id: str,
        account_id: str,
        created_by: str,
        m2m: dict[str, list[str]],
        options: dict[str, dict],
        ) -> None:
            """批量写多对多引用到 reference_link 中间表。"""
            for field_name, target_ids in m2m.items():
                if not target_ids:
                    continue
                link_table = _link_table(options.get(field_name, {}))
                # 懒建表（同 reference_link 结构）；统一表已在迁移创建
                await self.db.conn.execute(
                    "CREATE TABLE IF NOT EXISTS {t} (id VARCHAR(26) PRIMARY KEY, account_id VARCHAR(26) NOT NULL, source_collection_id VARCHAR(26) NOT NULL, source_record_id VARCHAR(26) NOT NULL, field_name VARCHAR(255) NOT NULL, target_collection_id VARCHAR(26) NOT NULL, target_record_id VARCHAR(26) NOT NULL, created_by VARCHAR(26) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())".format(t=link_table)
                )
                target_name = options.get(field_name, {}).get("collection")
                if not target_name:
                    continue
                target = await self.db.conn.fetchrow(
                    "SELECT id FROM collection WHERE name = $1 AND NOT is_deleted",
                    target_name,
                )
                if target is None:
                    continue
                for tid in target_ids:
                    await self.db.conn.execute(
                        "INSERT INTO {t} (id, account_id, source_collection_id, source_record_id, field_name, target_collection_id, target_record_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)".format(t=link_table),
                        str(ULID()),
                        account_id,
                        collection.id,
                        record_id,
                        field_name,
                        target["id"],
                        tid,
                        created_by,
                    )


    async def _check_write_fields(
        self,
        collection: Any,
        operation: str,
        data: dict[str, Any],
        viewer: MacroContext | None,
    ) -> None:
        """Reject fields outside the create/update allowlist."""
        if viewer is None:
            return
        allowed = await RuleService(self.db).field_visibility(
            collection.id, operation
        )
        if allowed is not None:
            disallowed = set(data) - allowed
            if disallowed:
                raise RuleDenied(
                    f"fields not allowed for {operation}: {sorted(disallowed)}"
                )

    async def _verify_create_rule(
        self,
        collection: Any,
        record_id: str,
        account_id: str,
        viewer: MacroContext | None,
    ) -> None:
        """Post-insert create_rule check; raises RuleDenied when it fails."""
        if viewer is None:
            return
        field_types = await self.all_field_types(collection.id)
        params: list[Any] = [record_id, account_id]
        rule = await self._rule_condition(
            collection, "create", field_types, params, viewer
        )
        if rule is None:
            return
        matches = await self.db.conn.fetchval(
            f'SELECT EXISTS (SELECT 1 FROM "{collection.physical_table}" '
            f"WHERE id = $1 AND account_id = $2 AND {rule})",
            *params,
        )
        if not matches:
            raise RuleDenied("create denied by collection rule")

    async def _row_matches_rule(
        self,
        collection: Any,
        record_id: str,
        account_id: str,
        rule: str,
        params: list[Any],
    ) -> bool:
        """Check a compiled rule against a specific row."""
        return bool(
            await self.db.conn.fetchval(
                f'SELECT EXISTS (SELECT 1 FROM "{collection.physical_table}" '
                f"WHERE id = $1 AND account_id = $2 AND {rule})",
                *params,
            )
        )

    async def _fire_automation(
        self,
        collection: Any,
        account_id: str,
        event: str,
        record_id: str,
        data: dict[str, Any],
        user_id: str,
    ) -> None:
        """Fire configured hooks + webhooks for a record event."""
        await fire_record_hooks(
            self.db,
            account_id=account_id,
            collection_id=collection.id,
            collection_name=collection.name,
            event=event,
            record_id=record_id,
            data=data,
        )
        await enqueue_webhooks(
            self.db,
            account_id=account_id,
            event=event,
            payload={
                "event": event,
                "collection": collection.name,
                "record_id": record_id,
                "user_id": user_id,
                "data": data,
            },
        )

    async def count_records(
        self,
        *,
        collection: Any,
        account_id: str,
        filters: Any = None,
        scoped: bool = True,
        viewer: MacroContext | None = None,
    ) -> int:
        """Count records matching filters (account-scoped unless public)."""
        field_types = await self.all_field_types(collection.id)
        if scoped:
            await self._set_account_context(account_id)
        params: list[Any] = []
        where: list[str] = []
        if scoped:
            params.append(account_id)
            where.append('"account_id" = $1')
        rule_condition = await self._rule_condition(
            collection, "list", field_types, params, viewer
        )
        if rule_condition:
            where.append(rule_condition)
        if filters:
            where.append(compile_filter(filters, field_types, params))
        computed = await self.computed_fields(collection.id)
        where_sql = f"WHERE {' AND '.join(where)} " if where else ""
        if computed:
            where_sql = self._substitute_computed(where_sql, computed)
        row = await self.db.conn.fetchrow(
            f'SELECT count(*)::int AS n FROM "{collection.physical_table}" {where_sql}',
            *params,
        )
        return int(row["n"] or 0) if row else 0

    async def get_records(
        self,
        *,
        collection: Any,
        account_id: str,
        record_ids: list[str],
        scoped: bool = True,
        viewer: MacroContext | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch many records by id (batch, order preserved)."""
        if not record_ids:
            return []
        field_types = await self.all_field_types(collection.id)
        if scoped:
            await self._set_account_context(account_id)
        placeholders = ", ".join(f"${i + 1}" for i in range(len(record_ids)))
        params: list[Any] = list(record_ids)
        base_where = f'"id" IN ({placeholders})'
        if scoped:
            params.append(account_id)
            base_where += f" AND account_id = ${len(params)}"
        rule_params = list(params)
        view_rule = await self._rule_condition(
            collection,
            "view",
            {**field_types, "id": "text", "account_id": "text"},
            rule_params,
            viewer,
        )
        if view_rule:
            base_where += f" AND {view_rule}"
        sql = f'SELECT * FROM "{collection.physical_table}" WHERE {base_where}'
        rows = await self.db.conn.fetch(sql, *params)
        decoded = [await self._row_to_dict(row, field_types) for row in rows]
        if viewer is not None:
            decoded = await RuleService(self.db).apply_read_rules(
                collection, "view", decoded, viewer
            )
        return decoded

    async def search_records(
        self,
        *,
        collection: Any,
        account_id: str,
        query: str,
        fields: list[str],
        limit: int = 20,
        scoped: bool = True,
        viewer: MacroContext | None = None,
    ) -> list[dict[str, Any]]:
        """ILIKE substring search across text-ish fields."""
        if limit < 1 or limit > 1000:
            raise QueryError("limit must be between 1 and 1000")
        if not query:
            return []
        field_types = await self.all_field_types(collection.id)
        if scoped:
            await self._set_account_context(account_id)
        searchable = [
            f for f in fields if f in field_types and "text" in field_types[f]
        ]
        if not searchable:
            raise QueryError("no searchable (text) fields")
        params: list[Any] = []
        where: list[str] = []
        if scoped:
            params.append(account_id)
            where.append('"account_id" = $1')
        rule_condition = await self._rule_condition(
            collection, "list", field_types, params, viewer
        )
        if rule_condition:
            where.append(rule_condition)
        params.append(f"%{query}%")
        where.append(
            "(" + " OR ".join(f'"{f}" ILIKE ${len(params)}' for f in searchable) + ")"
        )
        params.append(limit)
        sql = (
            f'SELECT * FROM "{collection.physical_table}" '
            f"WHERE {' AND '.join(where)} LIMIT ${len(params)}"
        )
        rows = await self.db.conn.fetch(sql, *params)
        decoded = [await self._row_to_dict(row, field_types) for row in rows]
        if viewer is not None:
            decoded = await RuleService(self.db).apply_read_rules(
                collection, "list", decoded, viewer
            )
        return decoded

    async def update_records(
        self,
        *,
        collection: Any,
        account_id: str,
        filters: Any,
        data: dict[str, Any],
        viewer: MacroContext | None = None,
    ) -> int:
        """Bulk update: apply the same field changes to every record matching filters."""
        if not data:
            raise QueryError("no fields to update")
        await self._set_account_context(account_id)
        field_types = await self.all_field_types(collection.id)
        await self._check_write_fields(collection, "update", data, viewer)
        meta = await self.field_meta(collection.id)
        normalized = await self._validate_record_data(field_types, data, meta)
        sets: list[str] = []
        params: list[Any] = []
        for name, value in normalized.items():
            params.append(value)
            definition = get_field_type(field_types[name])
            sets.append(f'"{name}" = ${len(params)}{definition.cast}')
        params.append((viewer.user_id if viewer else "") or "")
        sets.append(f'"updated_by" = ${len(params)}')
        sets.append("updated_at = now()")
        params.append(account_id)
        where: list[str] = ['"account_id" = $' + str(len(params))]
        rule_condition = await self._rule_condition(
            collection,
            "update",
            {**field_types, "id": "text", "account_id": "text"},
            params,
            viewer,
        )
        if rule_condition:
            where.append(rule_condition)
        if filters:
            where.append(compile_filter(filters, field_types, params))
        sql = (
            f'UPDATE "{collection.physical_table}" SET {", ".join(sets)} '
            f"WHERE {' AND '.join(where)}"
        )
        result = await self.db.conn.execute(sql, *params)
        count = int((result or "UPDATE 0").split()[-1])
        await write_audit(
            self.db,
            account_id=account_id,
            user_id=(viewer.user_id or account_id) if viewer else account_id,
            action="update_many",
            collection_name=collection.name,
            collection_id=collection.id,
            record_id=None,
            payload={"filters": filters, "data": normalized, "count": count},
        )
        return count

    async def export_records(
        self, *, collection: Any, account_id: str
    ) -> list[dict[str, Any]]:
        """Dump every record in the collection (cursor walk, no page gaps)."""
        all_records: list[dict[str, Any]] = []
        cursor: str | None = None
        while True:
            records, cursor = await self.list_records(
                collection=collection,
                account_id=account_id,
                limit=1000,
                cursor=cursor,
            )
            all_records.extend(records)
            if cursor is None:
                return all_records

    # -- aggregation -------------------------------------------------------

    async def aggregate(
        self,
        *,
        collection: Any,
        account_id: str,
        aggregates: Sequence[dict[str, Any]],
        filters: Any = None,
        group_by: Sequence[str] | None = None,
        having: Any = None,
        scoped: bool = True,
    ) -> list[dict[str, Any]]:
        """Aggregate records: count/sum/avg/min/max + group_by + having."""
        if not aggregates:
            raise QueryError("aggregate requires at least one operation")
        field_types = await self.all_field_types(collection.id)

        selections: list[str] = []
        params: list[Any] = []
        for aggregate in aggregates:
            op = aggregate.get("op")
            field = aggregate.get("field", "*")
            alias = aggregate.get("alias", f"{op}_{field}")
            if op not in _AGGREGATES:
                raise QueryError(f"unsupported aggregate {op!r}")
            if field != "*" and field not in field_types:
                raise QueryError(f"unknown aggregate field {field!r}")
            col_expr = "*" if field == "*" else f'"{field}"'
            selections.append(
                f"{op.upper()}({col_expr}) AS \"{alias}\""
            )
        computed = await self.computed_fields(collection.id)
        if computed:
            selections = [
                self._substitute_computed(selection, computed)
                for selection in selections
            ]

        where: list[str] = []
        if scoped:
            params.append(account_id)
            where.append('"account_id" = $1')
        if filters:
            where.append(compile_filter(filters, field_types, params))

        group_sql = ""
        if group_by:
            for field in group_by:
                if field not in field_types:
                    raise QueryError(f"unknown group_by field {field!r}")
            group_columns = [f'"{f}"' for f in group_by]
            if computed:
                group_columns = [
                    self._substitute_computed(c, computed) for c in group_columns
                ]
            selections = [*group_columns, *selections]
            group_sql = f'GROUP BY {", ".join(group_columns)}'

        having_sql = ""
        if having:
            # HAVING filters reference aggregate aliases (e.g. sum_qty), which are
            # numeric; extend the field map so compile_filter can cast them.
            having_field_types = dict(field_types)
            having_exprs: dict[str, str] = {}
            for aggregate in aggregates:
                op = aggregate.get("op") or ""
                field = aggregate.get("field", "*")
                alias = aggregate.get("alias", f"{op}_{field}")
                having_field_types[alias] = "number"
                column = "*" if field == "*" else f'"{field}"'
                having_exprs[alias] = f"{op.upper()}({column})"
            having_sql = f"HAVING {compile_filter(having, having_field_types, params, expr_fields=having_exprs)}"

        where_sql = f"WHERE {' AND '.join(where)} " if where else ""
        sql = (
            f'SELECT {", ".join(selections)} FROM "{collection.physical_table}" '
            f"{where_sql}{group_sql} {having_sql}"
        )
        rows = await self.db.conn.fetch(sql, *params)
        return [dict(row) for row in rows]

    # -- reference expansion -----------------------------------------------

    async def _expand_references(
        self,
        collection: Any,
        rows: list[dict[str, Any]],
        field_types: dict[str, str],
        expand: list[str],
        account_id: str,
    ) -> None:
        """Resolve reference fields in batch (in_ queries, no N+1)."""
        if not rows:
            return
        options = await self.field_options(collection.id)
        for field in expand:
            if field not in field_types or field_types[field] != "reference":
                continue
            # 系统 reference 字段：created_by/updated_by → user 表；account_id → account 表
            if field in ("created_by", "updated_by"):
                ids = [row[field] for row in rows if row.get(field)]
                if not ids:
                    continue
                target_rows = await self.db.conn.fetch(
                    'SELECT id, email FROM "user" WHERE id = ANY($1)',
                    ids,
                )
                by_id = {
                    trow["id"]: {"id": trow["id"], "name": trow["email"]}
                    for trow in target_rows
                }
                for row in rows:
                    if row.get(field) in by_id:
                        row[field] = by_id[row[field]]
                continue
            if field == "account_id":
                ids = [row[field] for row in rows if row.get(field)]
                if not ids:
                    continue
                target_rows = await self.db.conn.fetch(
                    "SELECT id, name FROM account WHERE id = ANY($1)",
                    ids,
                )
                by_id = {trow["id"]: {"id": trow["id"], "name": trow["name"]} for trow in target_rows}
                for row in rows:
                    if row.get(field) in by_id:
                        row[field] = by_id[row[field]]
                continue
            target_name = options.get(field, {}).get("collection")
            if not target_name:
                continue
            target = await self.db.conn.fetchrow(
                "SELECT id, physical_table, account_id FROM collection "
                "WHERE name = $1 AND NOT is_deleted",
                target_name,
            )
            if target is None:
                continue
            # 多对多：reference_link 中间表 → 每条记录一个 id 数组（label 由前端 refOptions 反查）
            if options.get(field, {}).get("relation") == "many_to_many":
                links = await self.db.conn.fetch(
                    ("SELECT source_record_id, target_record_id FROM {t} "
                     "WHERE source_collection_id = $1 AND field_name = $2 AND source_record_id = ANY($3)").format(t=_link_table(options.get(field, {}))),
                    collection.id,
                    field,
                    [row["id"] for row in rows],
                )
                # 反向：本集合记录作为 target（对方集合写入的 link）→ device 侧自动可见
                rev = await self.db.conn.fetch(
                    ("SELECT source_record_id, target_record_id FROM {t} "
                     "WHERE target_collection_id = $1 AND source_collection_id = $2 AND target_record_id = ANY($3)").format(t=_link_table(options.get(field, {}))),
                    collection.id,
                    target["id"],
                    [row["id"] for row in rows],
                )
                by_src: dict[str, list[str]] = {}
                for lnk in links:
                    by_src.setdefault(lnk["source_record_id"], []).append(lnk["target_record_id"])
                for lnk in rev:
                    by_src.setdefault(lnk["target_record_id"], []).append(lnk["source_record_id"])
                for row in rows:
                    row[field] = list(dict.fromkeys(by_src.get(row["id"], [])))
                continue
            ids = [row[field] for row in rows if row.get(field)]
            if not ids:
                continue
            target_rows = await self.db.conn.fetch(
                f'SELECT * FROM "{target["physical_table"]}" WHERE id = ANY($1) '
                "AND account_id = $2",
                ids,
                target["account_id"],
            )
            target_field_types = await self.all_field_types(target["id"])
            by_id = {
                trow["id"]: await self._row_to_dict(trow, target_field_types)
                for trow in target_rows
            }
            for row in rows:
                if row.get(field) in by_id:
                    row[field] = by_id[row[field]]
