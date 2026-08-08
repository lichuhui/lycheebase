"""OAuth 2.0 login endpoints (PRD M1: OAuth providers).

``GET /auth/oauth/{provider}/login`` redirects to the provider's authorize
page (CSRF state kept in a short-lived httpOnly cookie); the callback
exchanges the code, resolves/creates the user + identity, issues the same
JWT session cookie as password login, and lands on the dashboard.
"""

import secrets
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from iceaxe import DBConnection
from iceaxe.mountaineer import DatabaseDependencies
from mountaineer_auth.authorize import authorize_response  # type: ignore[import]

from lycheebase.config import get_config
from lycheebase.services.oauth import (
    authorize_url,
    exchange_code,
    fetch_userinfo,
    find_or_create_user,
    get_provider,
)

router = APIRouter(prefix="/auth/oauth", tags=["oauth"])

_STATE_COOKIE = "oauth_state"


def _redirect_uri(request: Request, provider: str) -> str:
    base = str(request.base_url).rstrip("/")
    return f"{base}/auth/oauth/{provider}/callback"


@router.get("/{provider}/login")
async def oauth_login(provider: str, request: Request) -> RedirectResponse:
    try:
        provider_cfg = get_provider(provider)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    state = secrets.token_urlsafe(24)
    redirect_uri = _redirect_uri(request, provider)
    response = RedirectResponse(
        url=authorize_url(provider_cfg, redirect_uri, state),
        status_code=302,
    )
    response.set_cookie(
        _STATE_COOKIE,
        state,
        httponly=True,
        samesite="lax",
        max_age=600,
        secure=False,
    )
    return response


@router.get("/{provider}/callback")
async def oauth_callback(
    provider: str,
    code: str,
    state: str,
    request: Request,
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> RedirectResponse:
    expected = request.cookies.get(_STATE_COOKIE)
    if not expected or expected != state:
        raise HTTPException(status_code=400, detail="state mismatch")

    try:
        provider_cfg = get_provider(provider)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    redirect_uri = _redirect_uri(request, provider)
    token = await exchange_code(provider_cfg, code, redirect_uri)
    info: dict[str, Any] = await fetch_userinfo(provider_cfg, token)
    user = await find_or_create_user(db, provider, info)

    response = RedirectResponse(url="/dashboard", status_code=307)
    response = authorize_response(
        response,
        user_id=cast(Any, user.id),  # ULID string via auth_compat shim
        auth_config=get_config(),
    )
    response.delete_cookie(_STATE_COOKIE)
    return response
