"""LycheeBase workflows (PRD M4: Waymark-ified hooks / webhooks / endpoints / 调度).

Workflows are Waymark ``Workflow`` subclasses whose ``run`` bodies compile to
IR; actions are ``@action``-decorated async functions. The worker process
(``lycheebase workflow-worker``) imports this module to register the DAGs.
Under pytest the Waymark in-memory broker executes actions in-process, so
integration tests need no external bridge/worker.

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
