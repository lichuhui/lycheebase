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
import re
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

# 用户动态注册的工作流（ADR-0005/0006）：graph → 编译产物存 workflow_version，
# 加载时 exec 进 lycheebase.workflows 命名空间（waymark ir_builder 只认
# workflow 所属模块 dir() 内的 @action）。
_USER_WORKFLOWS: dict[str, type] = {}
_USER_WORKFLOWS_LOADED = False


def build_workflow_source(name: str, graph: dict) -> str:
    """graph → Workflow 子类源码。见 services/workflow_dag.py。"""
    from lycheebase.services.workflow_dag import compile_graph

    return compile_graph(name, graph)


async def load_user_workflows(db: DBConnection) -> dict[str, type]:
    """已发布版本 compiled_source → 注册 Workflow 类（不重复编译）。"""
    global _USER_WORKFLOWS_LOADED
    _USER_WORKFLOWS.clear()
    import linecache

    import lycheebase.workflows as wf_mod

    rows = await db.conn.fetch(
        "SELECT w.name AS wf_name, v.compiled_source FROM workflow_version v "
        "JOIN workflow w ON w.id = v.workflow_id "
        "WHERE v.version = w.published_version"
    )
    new_names: list[str] = []
    for row in rows:
        name = row["wf_name"]
        source = row["compiled_source"]
        if not source:
            continue
        cls_name = re.sub(r"\W+", "_", name)
        filename = f"<userwf:{name}>"
        try:
            code_obj = compile(source, filename, "exec")
            exec(code_obj, wf_mod.__dict__)
            # waymark ir_builder 经 linecache/inspect 取源
            linecache.cache[filename] = (
                len(source), None, source.splitlines(keepends=True), filename,
            )
            _USER_WORKFLOWS[name] = wf_mod.__dict__[cls_name]
            new_names.append(cls_name)
        except Exception:
            logger.warning("failed to compile user workflow %s", name, exc_info=True)

    # 重载清理：上次注册、本次未注册的类从命名空间移除
    for cls_name in getattr(load_user_workflows, "_last_names", []):
        if cls_name not in new_names and hasattr(wf_mod, cls_name):
            del wf_mod.__dict__[cls_name]
    load_user_workflows._last_names = new_names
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
