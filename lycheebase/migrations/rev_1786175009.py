"""Workflow versioning: workflow + workflow_version replace workflow_def (ADR-0005/0006).

破坏性升级（ADR-0005）：线性 steps 数据不迁移，workflow_def 直接删除。
"""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175009"
    down_revision: str | None = "1786175008"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            'CREATE TABLE IF NOT EXISTS workflow ('
            ' id VARCHAR(26) PRIMARY KEY,'
            ' name VARCHAR(255) NOT NULL UNIQUE,'
            ' description TEXT,'
            ' draft_graph JSONB,'  # 编辑中未发布的图；NULL=与已发布一致/从未编辑
            ' published_version INTEGER NOT NULL DEFAULT 0,'
            ' created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()'
            ')'
        )
        await conn.execute(
            'CREATE TABLE IF NOT EXISTS workflow_version ('
            ' id VARCHAR(26) PRIMARY KEY,'
            ' workflow_id VARCHAR(26) NOT NULL REFERENCES workflow(id) ON DELETE CASCADE,'
            ' version INTEGER NOT NULL,'
            ' graph JSONB NOT NULL,'
            ' compiled_source TEXT NOT NULL,'
            ' created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),'
            ' UNIQUE (workflow_id, version)'
            ')'
        )
        # ADR-0006: 实例绑定版本——实例表由 waymark 惰性创建，存在时才补列
        exists = await conn.fetchval(
            "SELECT to_regclass('workflow_instance') IS NOT NULL"
        )
        if exists:
            await conn.execute(
                'ALTER TABLE workflow_instance ADD COLUMN IF NOT EXISTS '
                'workflow_version_id VARCHAR(26)'
            )
        await conn.execute("DROP TABLE IF EXISTS workflow_def")

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("DROP TABLE IF EXISTS workflow_version")
        await conn.execute("DROP TABLE IF EXISTS workflow")
