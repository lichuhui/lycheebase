"""SSO-enabled login controller (PRD M1/M9).

Subclasses the mountaineer-auth LoginController (inheriting its ``login``
passthrough action and JWT session flow) and renders a LycheeBase-owned
login page that also lists OAuth/SAML providers configured via
``OAUTH_PROVIDERS`` / ``SAML_PROVIDERS`` env.
"""

from pathlib import Path
from typing import Any

from fastapi import Depends, Request
from fastapi.responses import RedirectResponse
from mountaineer import ManagedViewPath  # type: ignore[import]
from mountaineer.render import LinkAttribute, Metadata  # type: ignore[import]
from mountaineer_auth import dependencies as AuthDependencies  # type: ignore[import]
from mountaineer_auth.controllers.login_controller import (  # type: ignore[import]
    LoginController as PluginLoginController,
    LoginRender,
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
