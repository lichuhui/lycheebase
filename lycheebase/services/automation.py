"""Automation services (PRD M4): hooks, custom endpoints, webhooks.

Wraps Waymark workflow dispatch: record hooks fire ``RecordHookWorkflow`` for
configured (collection, event) pairs; custom endpoints dispatch
``CustomEndpointWorkflow`` by slug; webhooks enqueue ``WebhookDeliveryWorkflow``
and record attempts in ``webhook_delivery``. All dispatch is fire-and-forget
(``asyncio.create_task``) so record CRUD latency is unaffected.
"""

import asyncio
import json
import logging
from typing import Any

from iceaxe import DBConnection
from ulid import ULID

logger = logging.getLogger(__name__)

WORKFLOW_NAMES = {
    "RecordHookWorkflow": "lycheebase.workflows.RecordHookWorkflow",
    "WebhookDeliveryWorkflow": "lycheebase.workflows.WebhookDeliveryWorkflow",
    "CustomEndpointWorkflow": "lycheebase.workflows.CustomEndpointWorkflow",
    "ScheduledCleanupWorkflow": "lycheebase.workflows.ScheduledCleanupWorkflow",
}


# 用户动态注册的工作流（方案 A）：workflow_def.steps → exec 生成的 Workflow 类。
# 键 = 工作流名，值 = 类。由 load_user_workflows(db) 填充（worker 启动 / API 惰性）。
_USER_WORKFLOWS: dict[str, type] = {}
_USER_WORKFLOWS_LOADED = False


def build_workflow_source(name: str, steps: list[dict]) -> str:
    """把 steps（[{action, args}]）生成 Workflow 子类源码。

    run 方法体 = 一串 ``await self.run_action(...)`` 调用（Waymark AST 编译）。
    """
    used_actions = sorted({s.get("action", "") for s in steps if s.get("action")})
    lines = [
        "from waymark import RetryPolicy, Workflow",
        "from lycheebase.workflows import " + ", ".join(used_actions) if used_actions else "pass",
        "",
        f"class {name}(Workflow):",
        f'    name = "{name}"',
        "",
        "    async def run(self, **inputs):",
        "        results = []",
    ]
    for step in steps:
        action = step.get("action", "")
        args = step.get("args") or {}
        arg_text = ", ".join(f"{k}={v!r}" for k, v in args.items())
        lines.append(
            f'        results.append(await self.run_action({action}({arg_text}), '
            'retry=RetryPolicy(attempts=2, backoff_seconds=0.1)))'
        )
    lines.append("        return results")
    return "\n".join(lines) + "\n"


async def load_user_workflows(db: DBConnection) -> dict[str, type]:
    """从 workflow_def 表读自定义工作流 → exec 动态生成 Workflow 类 → 注册。

    每次全量重载（数据量小）：保证 /workflows/create 后立即生效。
    """
    global _USER_WORKFLOWS_LOADED
    _USER_WORKFLOWS.clear()
    import json
    import linecache
    import sys
    import types

    rows = await db.conn.fetch("SELECT name, steps FROM workflow_def")
    for row in rows:
        name = row["name"]
        steps = json.loads(row["steps"]) if isinstance(row["steps"], str) else (row["steps"] or [])
        if not steps:
            continue
        source = build_workflow_source(name, steps)
        filename = f"lycheebase_userwf_{name}.py"
        mod = types.ModuleType(f"lycheebase_userwf_{name}")
        mod.__file__ = filename
        sys.modules[mod.__name__] = mod
        try:
            exec(compile(source, filename, "exec"), mod.__dict__)
            linecache.cache[filename] = (len(source), None, source.splitlines(keepends=True), filename)
            _USER_WORKFLOWS[name] = mod.__dict__[name]
        except Exception:
            logger.warning("failed to compile user workflow %s", name, exc_info=True)
    _USER_WORKFLOWS_LOADED = True
    return _USER_WORKFLOWS


def _workflow_class(name: str):
    """Resolve a workflow class by registered name (None if unknown)."""
    import importlib

    cls = _USER_WORKFLOWS.get(name)
    if cls is not None:
        return cls
    module_path = WORKFLOW_NAMES.get(name)
    if module_path is None:
        return None
    module_name, _, class_name = module_path.rpartition(".")
    module = importlib.import_module(module_name)
    return getattr(module, class_name)


async def fire_record_hooks(
    db: DBConnection,
    *,
    account_id: str,
    collection_id: str,
    collection_name: str,
    event: str,
    record_id: str,
    data: dict[str, Any],
) -> list[Any]:
    """Fire active hooks for (collection, event); returns workflow tasks."""
    rows = await db.conn.fetch(
        "SELECT id, workflow FROM hook WHERE account_id = $1 "
        "AND collection_id = $2 AND event = $3 AND is_active",
        account_id,
        collection_id,
        event,
    )
    fired: list[Any] = []
    for row in rows:
        workflow_cls = _workflow_class(row["workflow"])
        if workflow_cls is None:
            logger.warning("hook %s references unknown workflow %s", row["id"], row["workflow"])
            continue
        task = _dispatch(
            workflow_cls().run(
                event=event,
                collection=collection_name,
                record_id=record_id,
                data=data,
            )
        )
        fired.append(task)
    return fired


async def enqueue_webhooks(
    db: DBConnection,
    *,
    account_id: str,
    event: str,
    payload: dict[str, Any],
) -> list[Any]:
    """Create delivery rows for matching webhooks and dispatch the workflow."""
    rows = await db.conn.fetch(
        "SELECT id, url FROM webhook WHERE account_id = $1 AND is_active",
        account_id,
    )
    created: list[Any] = []
    for row in rows:
        events = row.get("events") or []
        if events and event not in events:
            continue
        delivery_id = str(ULID())
        await db.conn.execute(
            "INSERT INTO webhook_delivery (id, account_id, webhook_id, event, "
            "payload, status, created_at, updated_at) "
            "VALUES ($1, $2, $3, $4, $5, 'pending', now(), now())",
            delivery_id,
            account_id,
            row["id"],
            event,
            json.dumps(payload, default=str),
        )
        workflow_cls = _workflow_class("WebhookDeliveryWorkflow")
        if workflow_cls is not None:
            task = _dispatch(
                workflow_cls().run(url=row["url"], payload=payload, delivery_id=delivery_id)
            )
            created.append(task)
    return created


async def dispatch_custom_endpoint(
    db: DBConnection, *, slug: str, body: dict[str, Any]
) -> tuple[bool, str, Any | None]:
    """Dispatch a custom endpoint by slug; returns (found, workflow name)."""
    row = await db.conn.fetchrow(
        "SELECT id, workflow, account_id FROM custom_endpoint "
        "WHERE slug = $1 AND is_active",
        slug,
    )
    if row is None:
        return False, "", None
    workflow_cls = _workflow_class(row["workflow"])
    if workflow_cls is None:
        logger.warning("endpoint %s references unknown workflow %s", slug, row["workflow"])
        return True, row["workflow"], None
    task = _dispatch(workflow_cls().run(slug=slug, body=body, path_params={}))
    return True, row["workflow"], task


def _dispatch(coroutine: Any) -> Any | None:
    """Schedule a workflow coroutine on the running loop; returns the task."""
    try:
        return asyncio.get_running_loop().create_task(_run_workflow(coroutine))
    except RuntimeError:
        # No running loop (rare at import/teardown); log and drop.
        logger.warning("no event loop to dispatch workflow")
        return None


async def _run_workflow(coroutine: Any) -> None:
    try:
        await coroutine
    except Exception:  # noqa: BLE001 - workflow failures must not crash CRUD
        logger.exception("workflow execution failed")
