"""Add workflow_def table for user-registered workflows (方案 A: steps 可执行)."""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175003"
    down_revision: str | None = "1786175002"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            'CREATE TABLE IF NOT EXISTS workflow_def ('
            ' id VARCHAR(26) PRIMARY KEY,'
            ' name VARCHAR(255) NOT NULL UNIQUE,'
            ' description TEXT,'
            ' steps JSONB NOT NULL DEFAULT \'[]\'::jsonb,'
            ' created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()'
            ')'
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("DROP TABLE IF EXISTS workflow_def")
