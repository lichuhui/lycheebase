"""last_login — 记录用户最后登录时间（登录成功时由 LoginController 更新）。"""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175008"
    down_revision: str | None = "1786175007"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            'ALTER TABLE "user" ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ'
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute('ALTER TABLE "user" DROP COLUMN IF EXISTS last_login')
