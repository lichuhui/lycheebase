"""runner_instances.inputs — 记录每次调用的输入参数（同步 run 与 requeue 自执行）。"""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175010"
    down_revision: str | None = "1786175009"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            "ALTER TABLE runner_instances ADD COLUMN IF NOT EXISTS inputs BYTEA"
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("ALTER TABLE runner_instances DROP COLUMN IF EXISTS inputs")