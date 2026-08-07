"""Global configuration for LycheeBase.

Merges Mountaineer ``ConfigBase``, Iceaxe ``DatabaseConfig``, and the
mountaineer-auth ``AuthConfig`` into one frozen, environment-driven settings
object. It is registered as a singleton at import time by ``app.py``.
"""

from iceaxe.mountaineer import DatabaseConfig  # type: ignore[import]
from mountaineer import ConfigBase
from mountaineer_auth import AuthConfig

from lycheebase.models import User, VerificationState


class AppConfig(ConfigBase, DatabaseConfig, AuthConfig):
    """LycheeBase configuration.

    Loaded from environment variables and ``.env`` by Pydantic BaseSettings.
    Required fields: ``API_SECRET_KEY``, ``POSTGRES_HOST``, ``POSTGRES_USER``,
    ``POSTGRES_PASSWORD``, ``POSTGRES_DB``.
    """

    PACKAGE: str | None = "lycheebase"
    # Application metadata
    APP_NAME: str = "LycheeBase"
    APP_VERSION: str = "0.1.0"

    # Multi-tenancy behaviour (PRD M2)
    SINGLE_TENANT: bool = False

    # Iceaxe database defaults (overridden via environment / .env)
    POSTGRES_HOST: str = "localhost"
    POSTGRES_USER: str = "lycheebase"
    POSTGRES_PASSWORD: str = "lycheebase"
    POSTGRES_DB: str = "lycheebase"
    POSTGRES_PORT: int = 5432

    # Auth plugin wiring
    API_SECRET_KEY: str = "dev-secret-change-me"
    AUTH_USER: type = User
    AUTH_VERIFICATION_STATE: type = VerificationState


def get_config() -> AppConfig:
    """Return the global AppConfig singleton.

    ``AppConfig()`` is safe to call multiple times because it registers itself
    in Mountaineer's global config registry. The type ignore works around
    Pyright's stale resolution of pydantic-settings defaults in this scaffold.
    """
    return AppConfig()  # type: ignore[call-arg]
