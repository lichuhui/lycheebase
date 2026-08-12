"""Macro compilation (PRD §M4: @has_role, @owns_record, SQL macros).

Macros expand to parameterized SQL fragments at rule-compile time. Builtin
macros resolve the viewer context (user/role/groups/account); SQL macros are
stored fragments from the ``sql_macro`` table, inlined after a whitelist
validation (no statement separators / DML keywords). Per the PRD, an unknown
or failing macro compiles to FALSE (deny) so rule errors never leak rows.
"""

import re
from dataclasses import dataclass
from typing import Any

# Reject statement separators and DML/DDL keywords in user SQL macro bodies.
_DANGEROUS = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY"
    r"|EXECUTE|CALL)\b|;",
    re.IGNORECASE,
)


@dataclass
class MacroContext:
    """Viewer context for macro expansion."""

    user_id: str | None = None
    account_id: str | None = None
    role: str | None = None
    groups: list[str] | None = None

    @property
    def authenticated(self) -> bool:
        return self.user_id is not None


class MacroError(ValueError):
    pass


def _deny(reason: str) -> str:
    raise MacroError(reason)


def _safe_macro_body(body: str) -> str:
    if _DANGEROUS.search(body):
        raise MacroError("macro body contains disallowed SQL constructs")
    return body


class MacroEngine:
    """Compiles macro nodes into parameterized SQL fragments."""

    def __init__(self, db=None, account_id: str | None = None) -> None:
        self.db = db
        self.account_id = account_id

    async def compile(
        self,
        name: str,
        args: list,
        context: MacroContext,
        params: list,
    ) -> str:
        """Return a SQL condition fragment for a macro invocation."""
        macro_name = name if name.startswith("@") else f"@{name}"
        if macro_name == "@has_role":
            return await self._has_role(args, context, params)
        if macro_name in ("@owns_record", "@is_creator"):
            return self._owns_record(context, params)
        if macro_name == "@has_group":
            return await self._has_group(args, context, params)
        if macro_name == "@has_permission":
            return await self._has_permission(args, context, params)
        if macro_name == "@in_time_range":
            return self._in_time_range(args, params)
        return await self._sql_macro(macro_name, args, context, params)

    # -- builtins ----------------------------------------------------------

    async def _has_role(self, args: list, context: MacroContext, params: list) -> str:
        if len(args) != 1 or not context.authenticated or not context.account_id:
            return _deny("deny")
        params.extend([context.user_id, context.account_id, str(args[0])])
        n = len(params)
        return (
            "EXISTS (SELECT 1 FROM user_account_membership m "
            f"WHERE m.user_id = ${n - 2} AND m.account_id = ${n - 1} "
            f"AND m.role = ${n})"
        )

    def _owns_record(self, context: MacroContext, params: list) -> str:
        if not context.authenticated:
            return _deny("deny")
        params.append(context.user_id)
        return f'"created_by" = ${len(params)}'

    async def _has_group(self, args: list, context: MacroContext, params: list) -> str:
        if len(args) != 1 or not context.authenticated or not context.account_id:
            return _deny("deny")
        params.extend([context.user_id, str(args[0])])
        n = len(params)
        return (
            "EXISTS (SELECT 1 FROM user_group_membership gm "
            "JOIN user_group g ON g.id = gm.group_id "
            f"WHERE gm.user_id = ${n - 1} AND g.name = ${n})"
        )

    async def _has_permission(
        self, args: list, context: MacroContext, params: list
    ) -> str:
        if not context.authenticated or not context.account_id:
            return _deny("deny")
        # SnackBase-compatible: @has_permission(action, collection).
        # Legacy single-arg form @has_permission("collection.action") kept.
        if len(args) == 1:
            perm = str(args[0])
        elif len(args) == 2:
            action, collection = str(args[0]), str(args[1])
            perm = f"{collection}.{action}"
        else:
            return _deny("deny")
        params.extend([context.user_id, context.account_id, perm])
        n = len(params)
        return (
            "EXISTS (SELECT 1 FROM user_account_membership m "
            "JOIN role r ON r.account_id = m.account_id AND r.name = m.role "
            f"WHERE m.user_id = ${n - 2} AND m.account_id = ${n - 1} "
            f"AND ${n} = ANY(r.permissions))"
        )

    def _in_time_range(self, args: list, params: list) -> str:
        """SnackBase-compatible: current UTC hour within [start, end)."""
        if len(args) != 2:
            return _deny("deny")
        try:
            start_h, end_h = float(args[0]), float(args[1])
        except (TypeError, ValueError):
            return _deny("deny")
        if not (0 <= start_h < end_h <= 24):
            return _deny("deny")
        params.extend([start_h, end_h])
        n = len(params)
        return (
            f"EXTRACT(hour FROM now()) >= ${n - 1} "
            f"AND EXTRACT(hour FROM now()) < ${n}"
        )
    async def _sql_macro(
        self, name: str, args: list, context: MacroContext, params: list
    ) -> str:
        """Inline a stored SQL macro fragment (account-scoped, whitelisted).

        ``$1..$N`` refer to rule-expression arguments; ``@request.auth.id`` /
        ``@request.auth.account_id`` / ``@request.auth.role`` are context
        variables. Both are rewritten to global positional placeholders with
        values appended to ``params`` (appearance order), so the fragment is
        always parameterized (no string interpolation).
        """
        if self.db is None or self.account_id is None:
            return _deny("deny")
        bare = name.lstrip("@")
        row = await self.db.conn.fetchrow(
            "SELECT body FROM sql_macro WHERE name IN ($1, $2) "
            "AND account_id = $3 AND is_active",
            bare,
            f"@{bare}",
            self.account_id,
        )
        if row is None:
            return _deny("deny")
        body = _safe_macro_body(row["body"])

        bindings: list[Any] = []
        out: list[str] = []
        pos = 0
        for m in re.finditer(r"\$(\d+)|@request\.auth\.(id|account_id|role)", body):
            out.append(body[pos : m.start()])
            if m.group(1) is not None:
                idx = int(m.group(1)) - 1
                if idx < 0 or idx >= len(args):
                    return _deny("deny")
                bindings.append(args[idx])
            elif m.group(2) == "id":
                if not context.authenticated:
                    return _deny("deny")
                bindings.append(context.user_id)
            elif m.group(2) == "account_id":
                if not context.account_id:
                    return _deny("deny")
                bindings.append(context.account_id)
            else:
                if not context.role:
                    return _deny("deny")
                bindings.append(context.role)
            out.append(f"${len(params) + len(bindings)}")
            pos = m.end()
        out.append(body[pos:])
        params.extend(bindings)

        # PRD: SQL macro queries are bounded by a 5s statement timeout. The
        # fragment is inlined into the caller's query, so bound the statement.
        # SET LOCAL scopes the timeout to the current transaction only.
        await self.db.conn.execute("SET LOCAL statement_timeout = '5s'")
        return "".join(out)
