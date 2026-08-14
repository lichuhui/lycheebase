"""Add notification table for workflow send_notification action."""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175003"
    down_revision: str | None = "1786175003"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            'CREATE TABLE IF NOT EXISTS notification ('
            ' id VARCHAR(26) PRIMARY KEY,'
            ' user_id VARCHAR(26),'
            ' title TEXT,'
            ' message TEXT,'
            ' is_read BOOLEAN NOT NULL DEFAULT FALSE,'
            ' created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()'
            ')'
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("DROP TABLE IF EXISTS notification")
