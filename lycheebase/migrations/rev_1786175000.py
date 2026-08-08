"""Hot-path query indexes (performance parity with snackbase).

Audit log, collection fields, and webhook deliveries are filtered by
account/collection/webhook on every read; without indexes those are seq
scans. Indexes are raw DDL because iceaxe models don't declare indexes.
"""

from iceaxe.migrations.migrator import Migrator
from iceaxe.migrations.migration import MigrationRevisionBase

INDEXES = {
    "idx_audit_log_account": 'CREATE INDEX idx_audit_log_account ON audit_log(account_id)',
    "idx_collection_field_collection": 'CREATE INDEX idx_collection_field_collection ON collection_field(collection_id)',
    "idx_webhook_delivery_webhook": 'CREATE INDEX idx_webhook_delivery_webhook ON webhook_delivery(webhook_id)',
}


class MigrationRevision(MigrationRevisionBase):
    """Add hot-path query indexes."""

    up_revision: str = "1786175000"
    down_revision: str | None = "1786171044"

    async def up(self, migrator: Migrator) -> None:
        for sql in INDEXES.values():
            await migrator.db_connection.conn.execute(sql)

    async def down(self, migrator: Migrator) -> None:
        for name in INDEXES:
            await migrator.db_connection.conn.execute(f"DROP INDEX IF EXISTS {name}")
