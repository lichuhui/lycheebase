"""workflow_action — DB 注册的自定义动作（kind=sql|http，受限模板，无用户代码）。"""
from iceaxe.migrations.migration import MigrationRevisionBase
from iceaxe.migrations.migrator import Migrator


class MigrationRevision(MigrationRevisionBase):
    up_revision: str = "1786175012"
    down_revision: str | None = "1786175011"

    async def up(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute(
            """
            CREATE TABLE IF NOT EXISTS workflow_action (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                label TEXT,
                description TEXT,
                icon TEXT,
                group_name TEXT NOT NULL DEFAULT '自定义',
                kind TEXT NOT NULL CHECK (kind IN ('sql', 'http')),
                definition JSONB NOT NULL,
                enabled BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
            )
            """
        )

    async def down(self, migrator: Migrator) -> None:
        conn = migrator.db_connection.conn
        await conn.execute("DROP TABLE IF EXISTS workflow_action")
