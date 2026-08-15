"""Add collection.data_source (system/user)."""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175005"
    down_revision: str | None = "1786175005"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        # 'system' is 6 chars — VARCHAR(6)
        await conn.execute(
            "ALTER TABLE collection ADD COLUMN IF NOT EXISTS data_source VARCHAR(6) NOT NULL DEFAULT 'user'"
        )
        await conn.execute(
            "UPDATE collection SET data_source = 'system' WHERE name = 'device_login_probe'"
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("ALTER TABLE collection DROP COLUMN IF EXISTS data_source")
