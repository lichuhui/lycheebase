"""Tests for LycheeBase configuration."""

from lycheebase.config import AppConfig, get_config


def test_app_config_defaults():
    config = get_config()
    assert config.PACKAGE == "lycheebase"
    assert config.APP_NAME == "LycheeBase"
    assert config.POSTGRES_HOST == "localhost"
    assert config.POSTGRES_PORT == 5432
    assert config.SINGLE_TENANT is False
