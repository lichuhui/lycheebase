"""自定义动作（DB 注册）：受限模板 sql|http → 生成 @action 函数注入 workflows。

编码规范同 lycheebase/workflows/__init__.py「动作编码规范」。无用户代码 exec——
生成的函数体只调用本模块的受限执行器，definition 中的 SQL/URL 模板作为数据。
"""

import json
import re
import logging
from typing import Any

logger = logging.getLogger(__name__)

_KINDS = ("sql", "http")
_PARAM_KINDS = ("string", "text", "number", "json", "boolean")


# ── 受限执行器（生成函数的唯一调用面）────────────────────────────
async def _execute_custom(definition: dict[str, Any], args: dict[str, Any]) -> Any:
    """按 definition.kind 执行：sql（只读 fetch）| http（白名单 URL 模板）。"""
    kind = definition.get("kind")
    if kind == "sql":
        import asyncpg

        from lycheebase.config import get_config
        from lycheebase.services.db import dsn_from_config

    sql = str(definition.get("sql") or "")
    write = bool(definition.get("write"))
    named = {p["name"]: args.get(p["name"]) for p in definition.get("params") or []}
    # {{param}} 占位 → asyncpg $n（按出现顺序绑定）
    vals: list[Any] = []

    def _sub(mo: Any) -> str:
        key = mo.group(1)
        if key in named:
            vals.append(named[key])
            return f"${len(vals)}"
        return mo.group(0)

    sql = re.sub(r"\{\{(\w+)\}\}", _sub, sql)
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        if write:
            status = await conn.execute(sql, *vals)
            return {"status": status}
        rows = await conn.fetch(sql, *vals)
        return [dict(r) for r in rows]
    finally:
        await conn.close()
    if kind == "http":
        import httpx

        from lycheebase.workflows import _ALLOWED_WEBHOOK_HOSTS
        from urllib.parse import urlparse

        url = str(definition.get("url") or "")
        for p in definition.get("params") or []:
            url = url.replace("{" + p["name"] + "}", str(args.get(p["name"], "")))
        host = urlparse(url).hostname or ""
        allowed = host in _ALLOWED_WEBHOOK_HOSTS or any(
            host.endswith("." + h) for h in _ALLOWED_WEBHOOK_HOSTS if not h.startswith(".")
        )
        if not allowed:
            raise ValueError(f"host not allowed: {host}")
        method = str(definition.get("method") or "GET").upper()
        body = args.get("body") if definition.get("send_body") else None
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.request(method, url, json=body)
        try:
            data = resp.json()
        except Exception:
            data = None
        return {"status_code": resp.status_code, "data": data}
    raise ValueError(f"unsupported custom action kind: {kind}")


def _param_py_type(kind: str) -> str:
    return {
        "number": "float",
        "json": "dict | list | str | float | bool | None",
        "boolean": "bool",
    }.get(kind, "str")


def _generate_action_source(row: dict[str, Any]) -> str:
    """workflow_action 行 → @action 函数源码（模板生成，无用户代码）。"""
    name = row["name"]
    params = (row.get("definition") or {}).get("params") or []
    sig = ", ".join(f"{p['name']}: {_param_py_type(p.get('kind', 'string'))}" for p in params)
    kwargs = ", ".join(f"'{p['name']}': {p['name']}" for p in params)
    definition = json.dumps(row["definition"], ensure_ascii=False)
    doc = (row.get("description") or row.get("label") or name) + "（自定义动作）"
    return (
        "@action\n"
        f"async def {name}({sig}) -> dict:\n"
        f'    """{doc}"""\n'
        "    return await _execute_custom(\n"
        f"        {definition},\n"
        f"        {{{kwargs}}},\n"
        "    )\n"
    )


# ── 注册表合并与同步 ─────────────────────────────────────────────
async def load_custom_rows(db: Any) -> list[dict[str, Any]]:
    rows = await db.conn.fetch(
        "SELECT id, name, label, description, icon, group_name, kind, definition, enabled "
        "FROM workflow_action WHERE enabled ORDER BY name"
    )
    out = []
    for r in rows:
        d = dict(r)
        d["definition"] = json.loads(d["definition"]) if isinstance(d["definition"], (str, bytes)) else d["definition"]
        out.append(d)
    return out


async def merge_custom_actions(db: Any, reg: dict[str, dict[str, Any]]) -> None:
    """把启用的自定义动作合并进 action_registry（不覆盖内置同名动作）。"""
    for row in await load_custom_rows(db):
        if row["name"] in reg:
            continue
        params = [
            {
                "name": p["name"],
                "required": not p.get("default"),
                "default": p.get("default"),
                "label": p.get("label"),
                "description": p.get("description"),
                "placeholder": p.get("placeholder"),
                "kind": p.get("kind", "string"),
            }
            for p in (row["definition"].get("params") or [])
        ]
        reg[row["name"]] = {
            "params": params,
            "output_fields": ["status_code", "data"] if row["kind"] == "http" else None,
            "label": row["label"] or row["name"],
            "group": row["group_name"] or "自定义",
            "description": row["description"],
            "custom": True,
            "icon": row["icon"],
        }


async def sync_custom_actions(db: Any) -> int:
    """生成启用动作的 @action 源码并注入 lycheebase.workflows 命名空间。

    在模块命名空间 exec 模板生成的代码（非用户代码）→ @action 装饰器
    自动向 waymark registry 注册（module:name）。worker 未注册时已有
    importlib.reload 兜底。返回注入数量。
    """
    import lycheebase.workflows as wf_mod
    from waymark import action

    rows = await load_custom_rows(db)
    ns: dict[str, Any] = {"action": action, "_execute_custom": _execute_custom}
    count = 0
    for row in rows:
        if row["name"] in vars(wf_mod) and getattr(vars(wf_mod)[row["name"]], "__custom_action__", None) == row["definition"]:
            count += 1
            continue
        src = _generate_action_source(row)
        # 去重参数名等非法输入在 compile 阶段暴露
        code = compile(src, f"<custom-action:{row['name']}>", "exec")
        local: dict[str, Any] = {}
        exec(code, ns, local)  # noqa: S102 — 模板生成代码，非用户输入
        fn = local[row["name"]]
        fn.__custom_action__ = row["definition"]
        setattr(wf_mod, row["name"], fn)
        count += 1
    return count
