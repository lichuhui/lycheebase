"""Auth controllers (PRD M1).

Subclasses mountaineer-auth's ``SignupController`` to provision the user's
account on registration via the plugin's official ``signup_callback`` hook.

The subclass keeps the exact class name ``SignupController`` so Mountaineer's
generated API path (``/internal/api/signup_controller/signup``) and the
plugin's precompiled signup assets are reused unchanged. Login/logout/verify/
reset come from the plugin as-is.
"""

import asyncpg
from iceaxe import DBConnection
from mountaineer_auth.controllers.logout_controller import (
    LogoutController as PluginLogoutController,
)
from mountaineer_auth.controllers.signup_controller import (
    SignupController as PluginSignupController,
    SignupRequest,
)

from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config
from lycheebase.services.tenant import provision_account_for_signup


class LogoutController(PluginLogoutController):
    """Sign-out that lands on the login page instead of the M0 landing."""

    def __init__(self) -> None:
        super().__init__(post_logout_redirect="/auth/login")


class SignupController(PluginSignupController):
    """Signup that creates the user's account (XX####) + membership."""

    def __init__(self) -> None:
        super().__init__(signup_callback=self._provision_account)

    async def _provision_account(self, payload: SignupRequest) -> None:
        """Create the account + membership after the user row is inserted."""
        config = get_config()
        conn = await asyncpg.connect(dsn_from_config(config))
        db = DBConnection(conn)
        try:
            await db.initialize_types()
            await provision_account_for_signup(db, str(payload.username))
        finally:
            await db.close()
