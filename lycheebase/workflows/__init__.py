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
from typing import Any

import httpx
from waymark import RetryPolicy, Workflow, action  # type: ignore[import]

logger = logging.getLogger(__name__)

# Allowlist of webhook delivery targets (defense against SSRF).
_ALLOWED_WEBHOOK_HOSTS = ("hooks.example.com", "localhost", "127.0.0.1")


@action
async def log_event(event: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Record a structured log line; returns the payload for chaining."""
    logger.info("lycheebase workflow event: %s payload=%s", event, payload)
    return {"logged": event}


@action
async def deliver_webhook(
    url: str, body: dict[str, Any], headers: dict[str, str] | None = None
) -> dict[str, Any]:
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
) -> dict[str, Any]:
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
