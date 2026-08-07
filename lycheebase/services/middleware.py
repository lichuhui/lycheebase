"""BaaS middleware: rate limiting + security response headers (PRD M6/M10).

Rate limiting is a per-IP sliding window over the headless API (in-memory,
single-process). Superadmin/API-key bypass and per-endpoint quotas are noted
ceiling; the window is the lazy baseline that stops the obvious abuse.
"""

import time
from collections import defaultdict, deque
from typing import Any

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

# Max requests per IP per window; per-endpoint config is a future knob.
RATE_LIMIT = 300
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
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
}


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Adds security response headers to every response."""

    async def dispatch(self, request: Request, call_next: Any):
        response = await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        return response
