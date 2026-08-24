"""SSO-enabled login controller (PRD M1/M9).

Subclasses the mountaineer-auth LoginController (inheriting its ``login``
passthrough action and JWT session flow) and renders a LycheeBase-owned
login page that also lists OAuth/SAML providers configured via
``OAUTH_PROVIDERS`` / ``SAML_PROVIDERS`` env.

``login`` is overridden solely to reject deactivated accounts (is_active).
"""

from pathlib import Path
from typing import Any

from fastapi import Depends, Request, status
from fastapi.responses import JSONResponse, RedirectResponse
from iceaxe import DBConnection, select  # type: ignore[import]
from iceaxe.mountaineer import DatabaseDependencies  # type: ignore[import]
from mountaineer import CoreDependencies, ManagedViewPath, passthrough  # type: ignore[import]
from mountaineer.render import LinkAttribute, Metadata  # type: ignore[import]
from mountaineer_auth import dependencies as AuthDependencies  # type: ignore[import]
from mountaineer_auth.authorize import authorize_response  # type: ignore[import]
from mountaineer_auth.config import AuthConfig  # type: ignore[import]
from mountaineer_auth.controllers.login_controller import (  # type: ignore[import]
    LoginController as PluginLoginController,
    LoginInvalid,
    LoginRender,
    LoginRequest,
)

from lycheebase.services import oauth, saml


class SsoLoginRender(LoginRender):
    """Login render plus the configured SSO providers."""

    providers: list[dict[str, str]]


def _configured_providers() -> list[dict[str, str]]:
    providers: list[dict[str, str]] = [
        {"kind": "oauth", "name": name} for name in oauth.list_providers()
    ]
    providers.extend(
        {"kind": "saml", "name": name} for name in saml.list_providers()
    )
    return providers


class LoginController(PluginLoginController):
    """Login page that adds OAuth/SAML single sign-on buttons."""

    url = "/auth/login"
    view_path = (
        ManagedViewPath.from_view_root(
            str(Path(__file__).resolve().parent.parent / "views"),
            package_root_link=str(Path(__file__).resolve().parent.parent / "views"),
        )
        / "auth/login/page.tsx"
    )

    async def render(
        self,
        request: Request,
        after_login: str | None = None,
        user: Any = Depends(AuthDependencies.peek_user),
    ) -> SsoLoginRender:
        providers = _configured_providers()
        if user is not None:
            return SsoLoginRender(
                post_login_redirect="",
                include_signup_link=self.include_signup_link,
                providers=providers,
                metadata=Metadata(
                    explicit_response=RedirectResponse(
                        status_code=307,
                        url=after_login or self.post_login_redirect,
                    )
                ),
            )

        return SsoLoginRender(
            post_login_redirect=after_login or self.post_login_redirect,
            include_signup_link=self.include_signup_link,
            providers=providers,
            metadata=Metadata(
                title="Login",
                links=[
                    LinkAttribute(
                        rel="stylesheet",
                        href=f"{self._scripts_prefix}/auth_main.css",
                    )
                ],
            ),
        )

    @passthrough(exception_models=[LoginInvalid])
    async def login(
        self,
        login_payload: LoginRequest,
        auth_config: AuthConfig = Depends(
            CoreDependencies.get_config_with_type(AuthConfig)
        ),
        db_connection: DBConnection = Depends(DatabaseDependencies.get_db_connection),
    ) -> JSONResponse:
        user_model = auth_config.AUTH_USER
        matched_users = select(user_model).where(
            user_model.email == login_payload.username.strip().lower()
        )
        users = await db_connection.exec(matched_users)
        user = users[0] if users else None
        if user is None:
            raise LoginInvalid(invalid_reason="User not found.")
        if not getattr(user, "is_active", True):
            raise LoginInvalid(invalid_reason="Account deactivated.")
        if not user.verify_password(login_payload.password):
            raise LoginInvalid(invalid_reason="Invalid password.")

        response = JSONResponse(content=[], status_code=status.HTTP_200_OK)
        response = authorize_response(
            response,
            user_id=user.id,
            auth_config=auth_config,
            token_expiration_minutes=self.token_expiration_minutes,
        )

        await db_connection.conn.execute(
        'UPDATE "user" SET last_login = now() WHERE id = $1', user.id,
        )
        if self.login_callback:
            await self.login_callback(login_payload)

        return response
