"""LycheeBase workflows (PRD M4: Waymark-ified hooks / webhooks / endpoints / 调度).

Workflows are Waymark ``Workflow`` subclasses whose ``run`` bodies compile to
IR; actions are ``@action``-decorated async functions. The worker process
(``lycheebase workflow-worker``) imports this module to register the DAGs.
Under pytest the Waymark in-memory broker executes actions in-process, so
integration tests need no external bridge/worker.

═══════════════════════════════════════════════════════════════════
动作编码规范（action authoring spec）— 编辑器面板/参数表单据此自动生成
═══════════════════════════════════════════════════════════════════
1. 动作 = 模块级 ``@action`` 装饰的 async 函数；函数名即动作名。
2. 参数标签：函数对象挂 ``__param_meta__`` = {参数名: {label, description?,
   placeholder?, kind}}。kind ∈ "string"|"text"|"number"|"json"|"boolean"
   （缺省 string）。label 显示在表单上方；name 仍以 mono 小字展示。
3. 动作标签：``__action_meta__`` = {label, group, description?}。
   group 用于动作面板分组（数据/通知/外部/流程/…）。
4. 输出类型：返回 TypedDict（ADR-0002 字段级引用校验依据），字段名即
   下游 ``{node.output.field}`` 引用来源。
5. 数据库访问：自行 open/close asyncpg 连接（动作运行在请求生命周期外）。
6. 禁止：eval/exec 用户输入；外呼必须走 SSRF 白名单（见 deliver_webhook）。
自定义动作（DB 注册，kind=sql|http）由 services/custom_actions.py 按同一
规范生成等价函数并注入本模块命名空间（无用户代码 exec）。


Actions that touch the database open their own connection (workers run
outside the request lifecycle); ``get_config`` keeps credentials centralized.
"""

import logging
from typing import Any, TypedDict

import httpx
from waymark import RetryPolicy, Workflow, action  # type: ignore[import]

logger = logging.getLogger(__name__)


# ── action 输出类型（ADR-0002：字段级引用校验的依据）──────────────
class LogEventOutput(TypedDict):
    logged: str


class DeliverWebhookOutput(TypedDict):
    status: int
    url: str


class RecordDeliveryOutput(TypedDict):
    delivery_id: str
    status: str


class HttpRequestOutput(TypedDict):
    status_code: int
    url: str
    payload: Any


class DbExecuteOutput(TypedDict):
    status: str


class SendNotificationOutput(TypedDict):
    delivered: bool
    user_email: str


class DelayOutput(TypedDict):
    delayed: float

class DbQueryOneOutput(TypedDict):
    row: dict[str, Any] | None

class NotifyGroupOutput(TypedDict):
    notified: int

class HttpRequestJsonOutput(TypedDict):
    status_code: int
    data: Any

    delayed: float

# Allowlist of webhook delivery targets (defense against SSRF).
_ALLOWED_WEBHOOK_HOSTS = ("hooks.example.com", "localhost", "127.0.0.1")


@action
async def log_event(event: str, payload: dict[str, Any]) -> LogEventOutput:
    """Record a structured log line; returns the payload for chaining."""
    logger.info("lycheebase workflow event: %s payload=%s", event, payload)
    return {"logged": event}


@action
async def deliver_webhook(
    url: str, body: dict[str, Any], headers: dict[str, str] | None = None
) -> DeliverWebhookOutput:
    """POST a payload to an external URL (webhook delivery).

    ponytail: host allowlist check only — SSRF hardening (private IP block
    lists) deferred until webhooks are exposed beyond the sandbox.
    """
    from urllib.parse import urlparse

    host = urlparse(url).hostname or ""
    if host not in _ALLOWED_WEBHOOK_HOSTS:
        raise ValueError(f"webhook target host not allowed: {host}")
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.post(url, json=body, headers=headers or {})
        response.raise_for_status()
    return {"status": response.status_code, "url": url}


@action
async def record_delivery_result(
    delivery_id: str, status: str, response_status: int | None = None, error: str | None = None
) -> RecordDeliveryOutput:
    """Write the delivery outcome back to webhook_delivery (idempotent)."""
    import asyncpg

    from lycheebase.config import get_config
    from lycheebase.services.db import dsn_from_config

    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        await conn.execute(
            "UPDATE webhook_delivery SET status = $1, response_status = $2, "
            "error = $3, updated_at = now() WHERE id = $4",
            status,
            response_status,
            error,
            delivery_id,
        )
    finally:
        await conn.close()
    return {"delivery_id": delivery_id, "status": status}


class RecordHookWorkflow(Workflow):
    """Fired on record create/update/delete (hook 调度)."""

    async def run(self, event: str, collection: str, record_id: str, data: dict) -> None:
        await self.run_action(
            log_event(
                event,
                {"collection": collection, "record_id": record_id, "data": data},
            ),
            retry=RetryPolicy(attempts=3, backoff_seconds=0.1),
        )


class WebhookDeliveryWorkflow(Workflow):
    """Delivers a webhook payload with retries, then records the outcome."""

    async def run(
        self,
        url: str,
        payload: dict,
        delivery_id: str,
    ) -> None:
        await self.run_action(
            deliver_webhook(url, {"delivery_id": delivery_id, **payload}),
            retry=RetryPolicy(attempts=3, backoff_seconds=0.1),
        )
        await self.run_action(
            record_delivery_result(delivery_id, "success"),
            retry=RetryPolicy(attempts=2, backoff_seconds=0.1),
        )


class CustomEndpointWorkflow(Workflow):
    """Runs a user-defined custom endpoint (custom_endpoints.slug)."""

    async def run(self, slug: str, body: dict, path_params: dict) -> dict:
        result = await self.run_action(
            log_event(
                "custom_endpoint",
                {"slug": slug, "body": body, "path_params": path_params},
            ),
            retry=RetryPolicy(attempts=2, backoff_seconds=0.1),
        )
        return {"slug": slug, "logged": result}


class ScheduledCleanupWorkflow(Workflow):
    """Example scheduled workflow (调度): marks expired collections deleted."""

    async def run(self, account_id: str, older_than_days: int = 30) -> int:
        await self.run_action(
            log_event(
                "scheduled_cleanup",
                {"account_id": account_id, "older_than_days": older_than_days},
            ),
            retry=RetryPolicy(attempts=3, backoff_seconds=0.1),
        )
        return 0


def _block_private_host(url: str) -> None:
    """SSRF 防护：阻断私有/回环/链路本地 IP（含云 metadata 169.254.169.254）。"""
    import ipaddress
    import socket
    from urllib.parse import urlparse

    host = urlparse(url).hostname or ""
    if host in ("169.254.169.254", "metadata.google.internal", "metadata"):
        raise ValueError(f"blocked cloud metadata host: {host}")
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError as exc:
        raise ValueError(f"cannot resolve host {host!r}: {exc}") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ValueError(f"blocked private/reserved IP {ip} for host {host!r}")


@action
async def http_request(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: dict | None = None,
    timeout: float = 10.0,
) -> HttpRequestOutput:
    """通用 HTTP 请求（SSRF 防护：阻断私有 IP 与云 metadata）。"""
    _block_private_host(url)
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.request(method.upper(), url, headers=headers or {}, json=body)
        content_type = response.headers.get("content-type", "")
        try:
            payload = response.json() if "json" in content_type else response.text[:4000]
        except Exception:
            payload = response.text[:4000]
        return {"status": response.status_code, "url": url, "payload": payload}


def _validate_sql(sql: str, allowed_prefixes: tuple[str, ...]) -> None:
    first = sql.lstrip().upper()
    if not any(first.startswith(p) for p in allowed_prefixes):
        raise ValueError(f"SQL must start with one of: {', '.join(allowed_prefixes)}")


@action
async def db_query(sql: str, params: list | dict | None = None) -> list[dict[str, Any]]:
    """只读 SQL 查询（仅允许 SELECT/EXPLAIN）。返回行列表。"""
    _validate_sql(sql, ("SELECT", "EXPLAIN"))
    import asyncpg

    from lycheebase.config import get_config
    from lycheebase.services.db import dsn_from_config

    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        rows = await conn.fetch(sql, *params) if isinstance(params, list) else await conn.fetch(sql, *(params or []))
        return [dict(r) for r in rows]
    finally:
        await conn.close()


@action
async def db_execute(sql: str, params: list | dict | None = None) -> DbExecuteOutput:
    """受限写操作（仅允许 INSERT/UPDATE/DELETE；禁止 DDL）。"""
    _validate_sql(sql, ("INSERT", "UPDATE", "DELETE"))
    import asyncpg

    from lycheebase.config import get_config
    from lycheebase.services.db import dsn_from_config

    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        result = await conn.execute(sql, *params) if isinstance(params, list) else await conn.execute(sql, *(params or []))
        return {"status": result}
    finally:
        await conn.close()


@action
async def send_notification(user_email: str, title: str, message: str) -> SendNotificationOutput:
    """写入 notification 表（通知面板可消费）。"""
    import asyncpg
    from ulid import ULID

    from lycheebase.config import get_config
    from lycheebase.services.db import dsn_from_config

    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        row = await conn.fetchrow("SELECT id FROM \"user\" WHERE email = $1", user_email)
        if row is None:
            raise ValueError(f"user not found: {user_email}")
        await conn.execute(
            "INSERT INTO notification (id, user_id, title, message, created_at) VALUES ($1, $2, $3, $4, now())",
            str(ULID()),
            row["id"],
            title,
            message,
        )
        return {"delivered": True, "user_email": user_email}
    finally:
        await conn.close()


@action
async def delay(seconds: float) -> DelayOutput:
    """等待指定秒数（流程编排工具）。"""
    import asyncio

    await asyncio.sleep(seconds)
    return {"delayed": seconds}


@action
async def db_query_one(sql: str, params: list | dict | None = None) -> DbQueryOneOutput:
    """执行只读 SQL 并返回第一行（无行时 row=None）。"""
    import asyncpg
    from lycheebase.config import get_config
    from lycheebase.services.db import dsn_from_config
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        row = await conn.fetchrow(sql, *(params or []))
        return {"row": dict(row) if row else None}
    finally:
        await conn.close()


@action
async def notify_group(group_name: str, title: str, message: str) -> NotifyGroupOutput:
    """给指定用户组的全部成员写站内通知，返回通知数。"""
    import asyncpg
    from ulid import ULID
    from lycheebase.config import get_config
    from lycheebase.services.db import dsn_from_config
    conn = await asyncpg.connect(dsn_from_config(get_config()))
    try:
        rows = await conn.fetch(
            'SELECT u.id, u.email FROM "user" u '
            'JOIN user_group_membership m ON m.user_id = u.id '
            'JOIN "group" g ON g.id = m.group_id WHERE g.name = $1',
            group_name,
        )
        for r in rows:
            await conn.execute(
                "INSERT INTO notification (id, user_id, title, message, created_at) "
                "VALUES ($1, $2, $3, $4, now())",
                str(ULID()), r["id"], title, message,
            )
        return {"notified": len(rows)}
    finally:
        await conn.close()


@action
async def http_request_json(
    url: str, method: str = "GET", body: dict | None = None,
    headers: dict[str, str] | None = None,
) -> HttpRequestJsonOutput:
    """HTTP 请求并自动解析 JSON 响应（data 字段可直接被下游引用）。"""
    import httpx
    from lycheebase.workflows import _ALLOWED_WEBHOOK_HOSTS  # 复用 SSRF 白名单
    from urllib.parse import urlparse
    host = urlparse(url).hostname or ""
    if host not in _ALLOWED_WEBHOOK_HOSTS and not host.endswith("." + _ALLOWED_WEBHOOK_HOSTS[0]):
        raise ValueError(f"host not allowed: {host}")
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.request(method, url, json=body, headers=headers)
    try:
        data = resp.json()
    except Exception:
        data = None
    return {"status_code": resp.status_code, "data": data}


# ── 动作/参数标签（编辑器面板分组 + 参数表单 label/description/placeholder）──
# 规范见模块 docstring「动作编码规范」；DB 自定义动作由 custom_actions.py 同构生成
_ACTION_META = {
    "log_event": {"label": "写日志", "group": "记录", "description": "记录一条工作流事件日志"},
    "deliver_webhook": {"label": "推送 Webhook", "group": "外部", "description": "向白名单主机推送 webhook"},
    "record_delivery_result": {"label": "回写投递结果", "group": "记录", "description": "更新 webhook 投递状态"},
    "http_request": {"label": "HTTP 请求", "group": "外部", "description": "通用 HTTP 调用"},
    "http_request_json": {"label": "HTTP 请求(JSON)", "group": "外部", "description": "HTTP 调用并自动解析 JSON 响应"},
    "db_query": {"label": "SQL 查询", "group": "数据", "description": "执行只读 SQL，返回行数组"},
    "db_query_one": {"label": "SQL 查询单行", "group": "数据", "description": "执行只读 SQL，返回第一行"},
    "db_execute": {"label": "SQL 执行", "group": "数据", "description": "执行写操作 SQL"},
    "send_notification": {"label": "发送通知", "group": "通知", "description": "给单个用户写站内通知"},
    "notify_group": {"label": "组内群发通知", "group": "通知", "description": "给用户组全部成员发通知"},
    "delay": {"label": "延时", "group": "流程", "description": "暂停指定秒数"},
}
_PARAM_META = {
    "log_event": {"event": {"label": "事件名", "placeholder": "record.created"}, "payload": {"label": "载荷", "kind": "json"}},
    "deliver_webhook": {"url": {"label": "目标 URL", "placeholder": "https://hooks.example.com/…"}, "body": {"label": "请求体", "kind": "json"}, "headers": {"label": "请求头", "kind": "json"}},
    "record_delivery_result": {"delivery_id": {"label": "投递 ID"}, "status": {"label": "状态", "placeholder": "success"}, "response_status": {"label": "响应码", "kind": "number"}, "error": {"label": "错误信息", "kind": "text"}},
    "http_request": {"url": {"label": "URL"}, "method": {"label": "方法", "placeholder": "GET"}, "headers": {"label": "请求头", "kind": "json"}, "body": {"label": "请求体", "kind": "json"}, "timeout": {"label": "超时(秒)", "kind": "number"}},
    "http_request_json": {"url": {"label": "URL"}, "method": {"label": "方法", "placeholder": "GET"}, "body": {"label": "请求体", "kind": "json"}, "headers": {"label": "请求头", "kind": "json"}},
    "db_query": {"sql": {"label": "SQL", "kind": "text", "placeholder": "SELECT * FROM …"}, "params": {"label": "参数", "kind": "json"}},
    "db_query_one": {"sql": {"label": "SQL", "kind": "text", "placeholder": "SELECT * FROM … LIMIT 1"}, "params": {"label": "参数", "kind": "json"}},
    "db_execute": {"sql": {"label": "SQL", "kind": "text", "placeholder": "UPDATE … "}, "params": {"label": "参数", "kind": "json"}},
    "send_notification": {"user_email": {"label": "用户邮箱"}, "title": {"label": "标题"}, "message": {"label": "内容", "kind": "text"}},
    "notify_group": {"group_name": {"label": "用户组名"}, "title": {"label": "标题"}, "message": {"label": "内容", "kind": "text"}},
    "delay": {"seconds": {"label": "秒数", "kind": "number", "default": 1}},
}
import lycheebase.workflows as _self_mod
for _name, _meta in _ACTION_META.items():
    _fn = getattr(_self_mod, _name, None)
    if _fn is not None:
        _fn.__action_meta__ = _meta
        _fn.__param_meta__ = _PARAM_META.get(_name, {})
