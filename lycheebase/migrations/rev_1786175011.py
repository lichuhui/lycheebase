"""workflow.icon — 工作流列表/创建表单的展示图标（lucide 短名：activity/clock/db/globe/mail/branch/repeat/sparkles）。"""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175011"
    down_revision: str | None = "1786175010"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("ALTER TABLE workflow ADD COLUMN IF NOT EXISTS icon TEXT")

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("ALTER TABLE workflow DROP COLUMN IF EXISTS icon")
