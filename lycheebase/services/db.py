"""Database connection helpers."""

from typing import Any

from lycheebase.config import AppConfig


def dsn_from_config(config: AppConfig) -> str:
    """Build an asyncpg/postgres DSN from AppConfig."""
    return (
        f"postgresql://{config.POSTGRES_USER}:{config.POSTGRES_PASSWORD}"
        f"@{config.POSTGRES_HOST}:{config.POSTGRES_PORT}/{config.POSTGRES_DB}"
    )


def ensure_waymark_env(config: Any) -> None:
    """Set Waymark bridge env vars derived from app config (PRD M4).

    The Rust bridge needs the database DSN and the launcher needs the boot
    binary path; both are derived from the app config so ``runserver`` and the
    worker pick them up without manual env plumbing.
    """
    import os

    from pathlib import Path

    dsn = dsn_from_config(config)
    os.environ.setdefault("WAYMARK_DATABASE_URL", dsn)
    try:
        import waymark

        boot_binary = Path(waymark.__file__).resolve().parent / "bin" / "waymark-boot-singleton"
        if boot_binary.exists():
            os.environ.setdefault("WAYMARK_BOOT_COMMAND", str(boot_binary))
    except ImportError:
        pass
