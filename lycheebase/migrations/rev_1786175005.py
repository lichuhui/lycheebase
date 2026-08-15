"""Add category/display_name to collection; label/tips to collection_field."""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175004"
    down_revision: str | None = "1786175004"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            "ALTER TABLE collection ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General'"
        )
        await conn.execute(
            "ALTER TABLE collection ADD COLUMN IF NOT EXISTS display_name TEXT"
        )
        await conn.execute(
            "ALTER TABLE collection_field ADD COLUMN IF NOT EXISTS label TEXT"
        )
        await conn.execute(
            "ALTER TABLE collection_field ADD COLUMN IF NOT EXISTS tips TEXT"
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("ALTER TABLE collection DROP COLUMN IF EXISTS category")
        await conn.execute("ALTER TABLE collection DROP COLUMN IF EXISTS display_name")
        await conn.execute("ALTER TABLE collection_field DROP COLUMN IF EXISTS label")
        await conn.execute("ALTER TABLE collection_field DROP COLUMN IF EXISTS tips")
