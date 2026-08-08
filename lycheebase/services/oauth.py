"""OAuth 2.0 authorization-code flow (PRD M1).

Providers are configured via the ``OAUTH_PROVIDERS`` env var as a JSON map.
Endpoints/scope default to known templates (google/github/microsoft); only
``client_id``/``client_secret`` are strictly required, anything else may be
overridden per provider:

    {"github": {"client_id": "...", "client_secret": "..."}}
    {"okta": {"client_id": "...", "client_secret": "...",
              "authorize_url": "https://dev-xxxx.okta.com/oauth2/v1/authorize",
              "token_url": "https://dev-xxxx.okta.com/oauth2/v1/token",
              "userinfo_url": "https://dev-xxxx.okta.com/oauth2/v1/userinfo"}}

Works with any standard OAuth 2.0 provider. GitHub's ``/user`` endpoint
omits ``email`` unless the profile is public, so its ``/user/emails``
endpoint is consulted to resolve the primary verified email.
"""

import json
import os
import secrets
from typing import Any
from urllib.parse import urlencode

import httpx
from iceaxe import DBConnection, select

from lycheebase.models import User, UserAccountMembership, UserIdentity
from lycheebase.services.passwords import hash_password
from lycheebase.services.tenant import provision_account_for_signup


# Endpoint/scope defaults for well-known providers; env config fills in the
# credentials and may override any of these.
_PROVIDER_TEMPLATES: dict[str, dict[str, Any]] = {
    "google": {
        "authorize_url": "https://accounts.google.com/o/oauth2/v2/auth",
        "token_url": "https://oauth2.googleapis.com/token",
        "userinfo_url": "https://www.googleapis.com/oauth2/v3/userinfo",
        "scope": "openid email profile",
    },
    "github": {
        "authorize_url": "https://github.com/login/oauth/authorize",
        "token_url": "https://github.com/login/oauth/access_token",
        "userinfo_url": "https://api.github.com/user",
        "email_url": "https://api.github.com/user/emails",
        "scope": "read:user user:email",
    },
    "microsoft": {
        "authorize_url": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        "token_url": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        "userinfo_url": "https://graph.microsoft.com/oidc/userinfo",
        "scope": "openid email profile",
    },
}


def _providers() -> dict[str, dict[str, Any]]:
    try:
        configured = json.loads(os.environ.get("OAUTH_PROVIDERS", "{}"))
    except json.JSONDecodeError:
        configured = {}
    merged: dict[str, dict[str, Any]] = {}
    for name, cfg in configured.items():
        template = dict(_PROVIDER_TEMPLATES.get(name, {}))
        template.update(cfg)
        merged[name] = template
    return merged


def get_provider(name: str) -> dict[str, Any]:
    provider = _providers().get(name)
    if not provider:
        raise ValueError(f"unknown oauth provider {name!r}")
    if not provider.get("client_id") or not provider.get("client_secret"):
        raise ValueError(f"oauth provider {name!r} missing client_id/client_secret")
    return provider


def list_providers() -> list[str]:
    return sorted(_providers())


def authorize_url(provider: dict[str, Any], redirect_uri: str, state: str) -> str:
    params = urlencode(
        {
            "client_id": provider["client_id"],
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": provider.get("scope", "openid email profile"),
            "state": state,
        }
    )
    return f"{provider['authorize_url']}?{params}"


async def exchange_code(
    provider: dict[str, Any],
    code: str,
    redirect_uri: str,
    transport: httpx.AsyncBaseTransport | None = None,
) -> str:
    """Exchange the authorization code for an access token.

    Most providers honor ``Accept: application/json``; some (GitHub's token
    endpoint defaults) return form-encoded, so a non-JSON body is parsed as
    ``key=value`` pairs rather than failing.
    """
    async with httpx.AsyncClient(timeout=15, transport=transport) as client:
        response = await client.post(
            provider["token_url"],
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
                "client_id": provider["client_id"],
                "client_secret": provider["client_secret"],
            },
            headers={"Accept": "application/json"},
        )
        response.raise_for_status()
        try:
            return response.json()["access_token"]
        except (json.JSONDecodeError, KeyError):
            # Form-encoded fallback (e.g. GitHub without a JSON Accept header).
            params = dict(
                item.split("=", 1)
                for item in response.text.split("&")
                if "=" in item
            )
            return params["access_token"]


async def fetch_userinfo(
    provider: dict[str, Any],
    token: str,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    """Fetch the user profile; resolve email via email_url when missing."""
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=15, transport=transport) as client:
        response = await client.get(provider["userinfo_url"], headers=headers)
        response.raise_for_status()
        info = response.json()

        if not info.get("email") and provider.get("email_url"):
            emails_response = await client.get(
                provider["email_url"],
                headers={**headers, "X-GitHub-Api-Version": "2022-11-28"},
            )
            if emails_response.status_code == 200:
                emails = emails_response.json()
                if isinstance(emails, list):
                    for entry in emails:
                        if entry.get("primary") and entry.get("verified"):
                            info["email"] = entry.get("email")
                            break
        return info


async def find_or_create_user(
    db: DBConnection,
    provider_name: str,
    info: dict[str, Any],
) -> User:
    """Resolve a provider identity to a LycheeBase user, creating both if new.

    Reuses the signup tenant flow so OAuth first-login provisions a personal
    account (or the shared one in single-tenant mode). An existing user with
    the same email is linked rather than duplicated.
    """
    email = (info.get("email") or "").strip().lower()
    provider_user_id = str(info.get("sub") or info.get("id") or email)

    identities = await db.exec(
        select(UserIdentity).where(
            UserIdentity.provider == provider_name,
            UserIdentity.provider_user_id == provider_user_id,
        )
    )
    if identities:
        users = await db.exec(select(User).where(User.id == identities[0].user_id))
        if users:
            return users[0]

    users = await db.exec(select(User).where(User.email == email)) if email else []
    if users:
        user = users[0]
    else:
        user = User(
            email=email or f"{provider_name}-{provider_user_id}@oauth.local",
            # Unusable random credential: OAuth users sign in via the provider.
            hashed_password=hash_password(secrets.token_urlsafe(32)),
            is_verified=True,
            is_admin=False,
        )
        await db.insert([user])

    await db.insert(
        [
            UserIdentity(
                user_id=user.id,
                provider=provider_name,
                provider_user_id=provider_user_id,
            )
        ]
    )

    memberships = await db.exec(
        select(UserAccountMembership).where(UserAccountMembership.user_id == user.id)
    )
    if not memberships:
        await provision_account_for_signup(db, user.email)
    return user
