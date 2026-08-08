"""OAuth 2.0 authorization-code flow (PRD M1).

Providers are configured via the ``OAUTH_PROVIDERS`` env var as a JSON map:

    {"google": {"client_id": "...", "client_secret": "...",
                "authorize_url": "https://accounts.google.com/o/oauth2/v2/auth",
                "token_url": "https://oauth2.googleapis.com/token",
                "userinfo_url": "https://www.googleapis.com/oauth2/v3/userinfo",
                "scope": "openid email profile"}}

Works with any standard OAuth 2.0 provider (Google/GitHub/Microsoft/Okta...).
The client_id/secret live in env, not the DB — a provider config table can
follow when the console needs to manage them at runtime.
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


def _providers() -> dict[str, dict[str, Any]]:
    try:
        return json.loads(os.environ.get("OAUTH_PROVIDERS", "{}"))
    except json.JSONDecodeError:
        return {}


def get_provider(name: str) -> dict[str, Any]:
    provider = _providers().get(name)
    if not provider:
        raise ValueError(f"unknown oauth provider {name!r}")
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
    """Exchange the authorization code for an access token."""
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
        )
        response.raise_for_status()
        return response.json()["access_token"]


async def fetch_userinfo(
    provider: dict[str, Any],
    token: str,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    """Fetch the user profile from the provider's userinfo endpoint."""
    async with httpx.AsyncClient(timeout=15, transport=transport) as client:
        response = await client.get(
            provider["userinfo_url"],
            headers={"Authorization": f"Bearer {token}"},
        )
        response.raise_for_status()
        return response.json()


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
