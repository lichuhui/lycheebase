"""服务内 cron 调度执行器。

waymark 调度（schedule_workflow/queued_instances）依赖 gRPC worker 消费，
本部署不常驻 worker → 调度到期永不执行。此模块在应用进程内做等价物：
扫描 workflow_schedules 到期项 → running 落库 → 后台任务自执行 → 终态回写
（与 requeue 自执行同路径，ADR-0007 M2 扩展）。
"""
from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone

import asyncpg
from croniter import croniter

from lycheebase.config import get_config
from iceaxe import DBConnection


def next_run_at(expr: str, base: datetime | None = None) -> datetime:
    """cron 表达式 → 下个触发时刻（UTC）。"""
    base = base or datetime.now(timezone.utc)
    return croniter(expr, base).get_next(datetime)  # type: ignore[arg-type]


async def _execute_and_record(cfg: object, workflow_cls: type, instance_id: str) -> None:
    """独立连接执行工作流并回写终态（requeue/run 端点同款）。"""
    raw = await asyncpg.connect(
        host=cfg.POSTGRES_HOST, port=cfg.POSTGRES_PORT, user=cfg.POSTGRES_USER,
        password=cfg.POSTGRES_PASSWORD, database=cfg.POSTGRES_DB,
    )
    try:
        try:
            result = await workflow_cls().run()
            await raw.execute(
                "UPDATE runner_instances SET current_status='completed', result=$2, error=NULL "
                "WHERE instance_id = $1::uuid",
                instance_id, json.dumps(result).encode(),
            )
        except Exception as exc:  # noqa: BLE001
            try:
                await raw.execute(
                    "UPDATE runner_instances SET current_status='failed', result=NULL, error=$2 "
                    "WHERE instance_id = $1::uuid",
                    instance_id, str(exc).encode(),
                )
            except Exception:
                pass
    finally:
        await raw.close()


async def launch_instance(
    conn: asyncpg.Connection, workflow_cls: type, workflow_name: str,
    inputs: dict | None,
) -> str:
    """落 running 实例并后台执行（requeue/run/schedule 统一入口）。"""
    cfg = get_config()
    instance_id = str(uuid.uuid4())
    await conn.execute(
        "INSERT INTO runner_instances "
        "(instance_id, entry_node, workflow_name, current_status, created_at, inputs) "
        "VALUES ($1, $2, $3, 'running', now(), $4)",
        instance_id, str(uuid.uuid4()), workflow_name,
        json.dumps(inputs or {}).encode(),
    )
    asyncio.create_task(_execute_and_record(cfg, workflow_cls, instance_id))
    return instance_id


async def run_due_schedules() -> int:
    """执行所有到期的 active 调度，返回启动数量。err 时静默（下次循环再试）。"""
    from lycheebase.services.automation import _workflow_class, load_user_workflows

    cfg = get_config()
    raw = await asyncpg.connect(
        host=cfg.POSTGRES_HOST, port=cfg.POSTGRES_PORT, user=cfg.POSTGRES_USER,
        password=cfg.POSTGRES_PASSWORD, database=cfg.POSTGRES_DB,
    )
    launched = 0
    try:
        rows = await raw.fetch(
            "SELECT id, workflow_name, cron_expression, input_payload "
            "FROM workflow_schedules "
            "WHERE status='active' AND (next_run_at IS NULL OR next_run_at <= now()) "
            "LIMIT 20"
        )
        if not rows:
            return 0
        await load_user_workflows(DBConnection(raw))
        for row in rows:
            try:
                workflow_cls = _workflow_class(row["workflow_name"])
                if workflow_cls is None:
                    continue
                payload = row["input_payload"]
                inputs = json.loads(payload) if isinstance(payload, bytes) and payload else {}
                instance_id = await launch_instance(raw, workflow_cls, row["workflow_name"], inputs)
                await raw.execute(
                    "UPDATE workflow_schedules SET last_run_at=now(), last_instance_id=$2, "
                    "next_run_at=$3 WHERE id=$1",
                    row["id"], instance_id, next_run_at(row["cron_expression"]),
                )
                launched += 1
            except Exception:
                continue
    finally:
        await raw.close()
    return launched