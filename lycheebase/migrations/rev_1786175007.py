"""reference_link — 多对多引用中间表（方案：统一中间表而非每字段一表）。

source_collection_id + source_record_id + field_name 唯一定位一条源侧引用；
target 侧反查（删除目标记录时清理）走 target_collection_id + target_record_id。
"""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator

class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175006"
    down_revision: str | None = "1786175006"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            "CREATE TABLE IF NOT EXISTS reference_link ("
            " id VARCHAR(26) PRIMARY KEY,"
            " account_id VARCHAR(26) NOT NULL,"
            " source_collection_id VARCHAR(26) NOT NULL,"
            " source_record_id VARCHAR(26) NOT NULL,"
            " field_name VARCHAR(255) NOT NULL,"
            " target_collection_id VARCHAR(26) NOT NULL,"
            " target_record_id VARCHAR(26) NOT NULL,"
            " created_by VARCHAR(26) NOT NULL,"
            " created_at TIMESTAMPTZ NOT NULL DEFAULT now()"
            ")"
        )
        await conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_reference_link_source "
            "ON reference_link (source_collection_id, source_record_id, field_name)"
        )
        await conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_reference_link_target "
            "ON reference_link (target_collection_id, target_record_id)"
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("DROP TABLE IF EXISTS reference_link")
