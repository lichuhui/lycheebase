"""LycheeBase CLI.

Mirrors the SnackBase operational surface with Mountaineer + Iceaxe commands:
``runserver``, ``watch``, ``createdb``, ``migrate-generate``, ``migrate-apply``,
``migrate-rollback``.
"""

import asyncio

import asyncpg
import click
import uvicorn
from iceaxe.mountaineer import (  # type: ignore[import]
    apply_migration as iceaxe_apply,
    generate_migration as iceaxe_generate,
    rollback_migration as iceaxe_rollback,
)

from lycheebase.config import AppConfig, get_config


def _ensure_config() -> AppConfig:
    """Instantiate and return the global AppConfig singleton."""
    return get_config()


@click.group()
def main() -> None:
    """LycheeBase operational CLI."""
    pass


@click.command()
@click.option("--host", default="127.0.0.1", help="Bind host")
@click.option("--port", default=5006, type=int, help="Bind port")
@click.option("--reload", is_flag=True, default=False, help="Enable auto-reload")
def runserver(host: str, port: int, reload: bool) -> None:
    """Start the LycheeBase webserver."""
    _serve(host, port, reload)


def _serve(host: str, port: int, reload: bool) -> None:
    """Shared server bootstrap for runserver and watch."""
    config = _ensure_config()
    _prepare_frontend(config)
    uvicorn.run(
        "lycheebase.main:app",
        host=host,
        port=port,
        reload=reload or config.ENVIRONMENT == "development",
    )


def _prepare_frontend(config: AppConfig) -> None:
    """Generate Mountaineer's ``_server`` typehints in development mode.

    Plain uvicorn skips Mountaineer's build step, so render endpoints fail
    on first request without these files. Production deployments should
    pre-build the frontend instead (M5+)."""
    if config.ENVIRONMENT != "development":
        return
    from mountaineer.client_builder.builder import APIBuilder
    from lycheebase.app import create_app

    click.echo("Generating frontend typehints (_server)...")
    asyncio.run(APIBuilder(create_app()).build_use_server())


@click.command()
def watch() -> None:
    """Watch source files and rebuild frontend artifacts (dev server + reload)."""
    # ponytail: Mountaineer ships a proper watcher (handle_watch); for M0 this
    # alias regenerates _server then runs the reloading uvicorn server.
    click.echo("watch: delegating to runserver --reload")
    _serve("127.0.0.1", 5006, True)


async def _create_database(config: AppConfig) -> None:
    """Connect to the default postgres db and create the target database."""
    dsn = (
        f"postgresql://{config.POSTGRES_USER}:{config.POSTGRES_PASSWORD}"
        f"@{config.POSTGRES_HOST}:{config.POSTGRES_PORT}/postgres"
    )
    conn = await asyncpg.connect(dsn)
    try:
        result = await conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            config.POSTGRES_DB,
        )
        if result:
            click.echo(f"Database '{config.POSTGRES_DB}' already exists.")
        else:
            # postgres does not allow CREATE DATABASE in a transaction
            await conn.execute(f'CREATE DATABASE "{config.POSTGRES_DB}"')
            click.echo(f"Created database '{config.POSTGRES_DB}'.")
    finally:
        await conn.close()


@click.command()
def createdb() -> None:
    """Create the Postgres database if it doesn't exist, then apply migrations."""
    config = _ensure_config()
    asyncio.run(_create_database(config))
    # Apply migrations to the target database
    asyncio.run(iceaxe_apply())


# Tables owned by the Waymark Rust bridge (its own schema/bootstrap); iceaxe
# migrations must never generate diff operations against them (PRD §4.2).
WAYMARK_MANAGED_TABLES = [
    "_sqlx_migrations",
    "queued_instances",
    "runner_actions_done",
    "runner_instances",
    "worker_status",
    "workflow_schedules",
    "workflow_versions",
]

@click.command()
@click.option("--message", "-m", default=None, help="Migration message")
def migrate_generate(message: str | None) -> None:
    """Generate a new Iceaxe migration from the current TableBase models."""
    config = _ensure_config()

    async def _run() -> None:
        # Waymark's Rust bridge manages its own tables; exclude them so the
        # migration diff never tries to drop/recreate them (PRD §4.2).
        import asyncpg

        from iceaxe.migrations.cli import handle_generate
        from iceaxe.session import DBConnection

        from lycheebase.services.db import dsn_from_config

        conn = await asyncpg.connect(dsn_from_config(config))
        try:
            db = DBConnection(conn)
            await db.initialize_types()
            # Dynamic collection tables (col_%) are runtime-created DDL that
            # the schema engine owns; ignore them alongside Waymark's tables.
            dynamic = [
                row["table_name"]
                for row in await conn.fetch(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public' AND table_name LIKE 'col\\_%'"
                )
            ]
            await handle_generate(
                package=config.PACKAGE or "lycheebase",
                db_connection=db,
                message=message,
                ignore_tables=[*WAYMARK_MANAGED_TABLES, *dynamic],
            )
        finally:
            await conn.close()

    asyncio.run(_run())


@click.command()
def migrate_apply() -> None:
    """Apply pending Iceaxe migrations."""
    _ensure_config()
    asyncio.run(iceaxe_apply())


@click.command()
def migrate_rollback() -> None:
    """Rollback the most recently applied Iceaxe migration."""
    _ensure_config()
    asyncio.run(iceaxe_rollback())


@click.command()
@click.option("--worker-id", default=0, type=int, help="Logical worker identifier")
@click.option(
    "--bridge",
    default="127.0.0.1:24117",
    help="gRPC address of the Waymark bridge singleton",
)
def workflow_worker(worker_id: int, bridge: str) -> None:
    """Run a Waymark workflow worker for lycheebase.workflows (PRD M4).

    Requires the bridge singleton (auto-booted on first workflow dispatch, or
    start it explicitly: WAYMARK_DATABASE_URL=... waymark-boot-singleton).
    """
    from lycheebase.app import create_app  # noqa: F401  # register app env
    from lycheebase.config import get_config
    from lycheebase.services.db import ensure_waymark_env

    ensure_waymark_env(get_config())

    # 预加载用户自定义工作流（workflow_def.steps → exec 动态类）：
    # worker 进程独立，需在派发前把动态 DAG 编译进本进程。
    import asyncio
    import asyncpg
    from iceaxe import DBConnection
    from lycheebase.services.automation import load_user_workflows
    from lycheebase.services.db import dsn_from_config

    async def _preload_user_workflows() -> None:
        conn = await asyncpg.connect(dsn_from_config(get_config()))
        db = DBConnection(conn)
        try:
            await db.initialize_types()
            await load_user_workflows(db)
        finally:
            await db.close()

    asyncio.run(_preload_user_workflows())
    from waymark.worker import main as waymark_worker_main

    waymark_worker_main(
        [
            "--bridge",
            bridge,
            "--worker-id",
            str(worker_id),
            "--user-module",
            "lycheebase.workflows",
        ]
    )


main.add_command(runserver)
main.add_command(watch)
main.add_command(workflow_worker)
main.add_command(createdb)
main.add_command(migrate_generate, name="migrate-generate")
main.add_command(migrate_apply, name="migrate-apply")
main.add_command(migrate_rollback, name="migrate-rollback")


if __name__ == "__main__":
    main()
