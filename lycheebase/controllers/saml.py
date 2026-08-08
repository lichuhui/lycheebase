"""SAML 2.0 login endpoints (PRD M1: Okta/Azure AD/generic IdPs).

``GET /auth/saml/{provider}/login`` builds a signed-out AuthnRequest and
redirects to the IdP SSO URL (HTTP-Redirect binding). ``POST
/auth/saml/{provider}/acs`` receives the base64 SAMLResponse, verifies the
IdP signature, resolves/creates the user (reusing the OAuth identity link),
issues the JWT session cookie, and lands on the dashboard.
"""

import secrets
from typing import Any, cast

from fastapi import APIRouter, Depends, Form, HTTPException, Request
from fastapi.responses import RedirectResponse
from iceaxe import DBConnection
from iceaxe.mountaineer import DatabaseDependencies
from mountaineer_auth.authorize import authorize_response  # type: ignore[import]

from lycheebase.config import get_config
from lycheebase.services.oauth import find_or_create_user
from lycheebase.services.saml import (
    build_authn_request,
    decode_saml_response,
    encode_saml_request,
    get_provider,
    parse_response,
)

router = APIRouter(prefix="/auth/saml", tags=["saml"])

_RELAY_COOKIE = "saml_relay"


def _acs_url(request: Request, provider: str) -> str:
    base = str(request.base_url).rstrip("/")
    return f"{base}/auth/saml/{provider}/acs"


@router.get("/{provider}/login")
async def saml_login(provider: str, request: Request) -> RedirectResponse:
    try:
        provider_cfg = get_provider(provider)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    request_id = "_" + secrets.token_hex(16)
    acs_url = _acs_url(request, provider)
    xml = build_authn_request(provider_cfg, acs_url, request_id)

    response = RedirectResponse(
        url=f"{provider_cfg['sso_url']}?SAMLRequest={encode_saml_request(xml)}",
        status_code=302,
    )
    response.set_cookie(
        _RELAY_COOKIE,
        request_id,
        httponly=True,
        samesite="lax",
        max_age=600,
        secure=False,
    )
    return response


@router.post("/{provider}/acs")
async def saml_acs(
    provider: str,
    request: Request,
    # SAML HTTP-POST binding submits a form-encoded body (SAMLResponse +
    # RelayState), per the spec — not JSON.
    SAMLResponse: str = Form(...),
    RelayState: str | None = Form(default=None),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> RedirectResponse:
    try:
        provider_cfg = get_provider(provider)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    # RelayState round-trips the AuthnRequest ID; reject mismatches.
    relay = request.cookies.get(_RELAY_COOKIE)
    if RelayState and relay and RelayState != relay:
        raise HTTPException(status_code=400, detail="relay state mismatch")

    try:
        saml_xml = decode_saml_response(SAMLResponse)
        info: dict[str, Any] = parse_response(
            saml_xml,
            provider_cfg,
            _acs_url(request, provider),
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"invalid SAML response: {exc}") from exc

    user = await find_or_create_user(db, f"saml-{provider}", info)

    # 302 (not 307): the ACS is a POST; a 307 would replay POST against the
    # GET-only dashboard and 405.
    response = RedirectResponse(url="/dashboard", status_code=302)
    response = authorize_response(
        response,
        user_id=cast(Any, user.id),  # ULID string via auth_compat shim
        auth_config=get_config(),
    )
    response.delete_cookie(_RELAY_COOKIE)
    return response
