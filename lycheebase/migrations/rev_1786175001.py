"""Add updated_by to existing dynamic collection tables.

New collections already get updated_by from schema_engine's CREATE TABLE;
existing physical tables (created before this revision) don't. Backfill
them idempotently — the operator column starts empty and is populated on
the next update.
"""

from iceaxe.migrations.migrator import Migrator
from iceaxe.migrations.migration import MigrationRevisionBase


class MigrationRevision(MigrationRevisionBase):
    """Add updated_by column to existing collection tables."""

    up_revision: str = "1786175001"
    down_revision: str | None = "1786175000"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        tables = await conn.fetch(
            "SELECT physical_table FROM collection"
        )
        for row in tables:
            await conn.execute(
                f'ALTER TABLE "{row["physical_table"]}" '
                "ADD COLUMN IF NOT EXISTS updated_by text NOT NULL DEFAULT ''"
            )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        tables = await conn.fetch(
            "SELECT physical_table FROM collection"
        )
        for row in tables:
            await conn.execute(
                f'ALTER TABLE "{row["physical_table"]}" '
                "DROP COLUMN IF EXISTS updated_by"
            )
