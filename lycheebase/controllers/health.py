"""Health probe endpoints.

Plain FastAPI routes mounted on the app with exact paths. Mountaineer's
``@passthrough`` actions mount at ``/internal/api/...`` instead, so probes use
bare routes for the exact ``/health``, ``/ready``, ``/live`` surface that
orchestration/infra expects.
"""

from fastapi import FastAPI
from pydantic import BaseModel

from lycheebase.config import get_config


class HealthResponse(BaseModel):
    status: str
    service: str


def register_health_routes(app: FastAPI) -> None:
    """Mount exact-path health probes: ``/health``, ``/ready``, ``/live``."""

    def probe(status: str):
        return lambda: HealthResponse(status=status, service=get_config().APP_NAME)

    app.get("/health")(probe("ok"))
    app.get("/ready")(probe("ready"))
    app.get("/live")(probe("alive"))
