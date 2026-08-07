"""Tests for the headless health controller."""

import pytest
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app


@pytest.fixture()
def app_client():
    app = create_app().app
    return AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
    )


@pytest.mark.asyncio
async def test_health_ok(app_client):
    async with app_client as client:
        response = await client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "LycheeBase"


@pytest.mark.asyncio
async def test_ready_ok(app_client):
    async with app_client as client:
        response = await client.get("/ready")
    assert response.status_code == 200
    assert response.json()["status"] == "ready"


@pytest.mark.asyncio
async def test_live_ok(app_client):
    async with app_client as client:
        response = await client.get("/live")
    assert response.status_code == 200
    assert response.json()["status"] == "alive"
