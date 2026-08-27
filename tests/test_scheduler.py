"""服务内 cron 调度器核心逻辑自检：cron 下次触发 + 到期扫描执行。"""
import asyncio
import json
import os
import uuid
from datetime import datetime, timedelta, timezone

import asyncpg

from lycheebase.services.scheduler import next_run_at, run_due_schedules


def test_next_run_at() -> None:
    base = datetime(2026, 8, 27, 10, 15, 30, tzinfo=timezone.utc)
    assert next_run_at("* * * * *", base) == datetime(2026, 8, 27, 10, 16, 0, tzinfo=timezone.utc)
    assert next_run_at("0 8 * * *", base) == datetime(2026, 8, 28, 8, 0, 0, tzinfo=timezone.utc)
    assert next_run_at("*/5 * * * *", base).minute in (20, 25)
    print("cron 触发计算 OK")


async def test_due_schedule_executes(monkeypatch) -> None:
    # 宿主侧连容器 postgres（.env 是容器内网值 5432；monkeypatch 局部还原避免污染全量）
    from mountaineer import config as _mcfg
    _mcfg.unregister_config()  # 解除全局 config 锁，允许本测试用容器库 env
    monkeypatch.setenv("POSTGRES_HOST", "127.0.0.1")
    monkeypatch.setenv("POSTGRES_PORT", "5433")
    monkeypatch.setenv("POSTGRES_USER", "lycheebase")
    monkeypatch.setenv("POSTGRES_PASSWORD", "lycheebase")
    monkeypatch.setenv("POSTGRES_DB", "lycheebase")
    dsn = "postgresql://lycheebase:lycheebase@127.0.0.1:5433/lycheebase"
    c = await asyncpg.connect(dsn)
    sid = str(uuid.uuid4())
    try:
        await c.execute(
            "INSERT INTO workflow_schedules (id, workflow_name, schedule_name, schedule_type, cron_expression, input_payload, status, next_run_at) "
            "VALUES ($1, 'order_fulfillment', 'verify', 'cron', '* * * * *', $2, 'active', now() - interval '1 second')",
            sid, json.dumps({"verify": True}).encode(),
        )
        launched = await run_due_schedules()
        assert launched >= 1, "到期调度应被启动"
        row = await c.fetchrow("SELECT last_run_at IS NOT NULL AS ran FROM workflow_schedules WHERE id=$1", sid)
        assert row["ran"], "调度应回写 last_run_at"
        print("到期调度自动执行 OK")
    finally:
        await c.execute("DELETE FROM workflow_schedules WHERE id=$1", sid)
        await c.close()
        _mcfg.unregister_config()  # 恢复：后续 get_config 按 .env 重建


def main() -> None:
    test_next_run_at()
    asyncio.run(test_due_schedule_executes())
    print("all scheduler checks passed")


if __name__ == "__main__":
    main()