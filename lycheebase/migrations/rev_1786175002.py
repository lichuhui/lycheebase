"""Add is_active to the user table (admin deactivation, ui/users.html).

The reference users page supports deactivating/reactivating accounts;
mountaineer-auth's UserAuthMixin has no such flag. Add it with a safe
default so existing users stay active.
"""

from iceaxe.migrations.migrator import Migrator
from iceaxe.migrations.migration import MigrationRevisionBase


class MigrationRevision(MigrationRevisionBase):
    """Add is_active column to user."""

    up_revision: str = "1786175002"
    down_revision: str | None = "1786175001"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            'ALTER TABLE "user" ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT TRUE'
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute('ALTER TABLE "user" DROP COLUMN IF EXISTS is_active')
