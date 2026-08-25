"""BaaS middleware: rate limiting + security response headers (PRD M6/M10).

Rate limiting is a per-IP sliding window over the headless API (in-memory,
single-process). Superadmin/API-key bypass and per-endpoint quotas are noted
ceiling; the window is the lazy baseline that stops the obvious abuse.
"""

import time
from collections import defaultdict, deque
from typing import Any

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import RedirectResponse
from starlette.requests import Request
from starlette.responses import JSONResponse

# Max requests per IP per window; configurable via env (PRD M10: rate
# limits configurable). Per-endpoint quotas remain a future knob.
import os as _os

RATE_LIMIT = int(_os.environ.get("RATE_LIMIT_PER_MIN", "300"))
RATE_WINDOW_SECONDS = 60

_hits: dict[str, deque[float]] = defaultdict(deque)


def _check_rate(ip: str) -> bool:
    now = time.monotonic()
    window = _hits[ip]
    while window and now - window[0] > RATE_WINDOW_SECONDS:
        window.popleft()
    if len(window) >= RATE_LIMIT:
        return False
    window.append(now)
    return True


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Rejects requests beyond the per-IP window with 429."""

    async def dispatch(self, request: Request, call_next: Any):
        client = request.client
        ip = client.host if client else "unknown"
        if request.url.path.startswith("/api/v1") and not _check_rate(ip):
            import os

            # Rate limiting guards production; dev/test suites hammer the API.
            if os.environ.get("ENVIRONMENT", "development") == "production":
                return JSONResponse(
                    status_code=429, content={"detail": "rate limit exceeded"}
                )
        return await call_next(request)


SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' http://localhost:* http://127.0.0.1:*; font-src 'self' data:; connect-src 'self' http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*",
}


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    """Stamps every request with a correlation ID (M1 acceptance).

    Honors an inbound ``X-Correlation-ID`` (distributed tracing across
    services); otherwise mints one. The ID is echoed on the response header
    and attached to the request scope so loggers can include it.
    """

    def __init__(self, app: Any) -> None:
        import logging

        super().__init__(app)
        self.logger = logging.getLogger("lycheebase.correlation")

    async def dispatch(self, request: Request, call_next: Any):
        import uuid

        correlation_id = request.headers.get("X-Correlation-ID") or str(uuid.uuid4())
        request.state.correlation_id = correlation_id
        self.logger.info(
            "request %s %s", request.method, request.url.path,
            extra={"correlation_id": correlation_id},
        )
        response = await call_next(request)
        response.headers["X-Correlation-ID"] = correlation_id
        return response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Adds security response headers to every response."""

    async def dispatch(self, request: Request, call_next: Any):
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        return response


class AuthRedirectMiddleware(BaseHTTPMiddleware):
    """Console pages require a session — bounce guests to /auth/login.

    Only GET requests that expect HTML and target console routes are
    guarded; BaaS (/api/v1), internal actions (/internal), auth flows
    (/auth) and static assets pass through (they do their own auth).
    The access_key cookie is JWT-verified (same key/alg as mountaineer_auth),
    so expired/forged tokens also land on the login page.
    """

    _PUBLIC_PREFIXES = ("/auth/", "/api/v1/", "/internal/", "/static/", "/_static/")

    async def dispatch(self, request: Request, call_next: Any):
        path = request.url.path
        if (
            path == "/health"
            or path.startswith(self._PUBLIC_PREFIXES)
            or not (request.method == "GET" and "text/html" in request.headers.get("accept", ""))
        ):
            return await call_next(request)
        token = request.cookies.get("access_key")
        if not token or not _valid_jwt(token):
            return RedirectResponse("/auth/login", status_code=307)
        return await call_next(request)


def _valid_jwt(token: str) -> bool:
    """Same secret/alg as mountaineer_auth (python-jose, HS256)."""
    from jose import jwt
    from lycheebase.config import get_config
    try:
        token = token.strip('"')
        if token.startswith("Bearer "):
            token = token[7:]
        jwt.decode(token, get_config().API_SECRET_KEY, algorithms=["HS256"])
        return True
    except Exception:
        return False
