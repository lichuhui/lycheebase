import asyncio

import pytest

from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config
from lycheebase.services import events

pytestmark = pytest.mark.asyncio


async def test_postgres_listen_notify_round_trip():
    """Events published via NOTIFY are forwarded into the in-memory bus (PRD M6)."""
    dsn = dsn_from_config(get_config())

    # Start listener
    await events.start_postgres_listener(dsn)
    assert events._notify_conn is not None

    # Subscribe before the cross-process event arrives
    queue = events.subscribe()

    # Simulate another process sending the same payload via Postgres NOTIFY
    import asyncpg

    conn = await asyncpg.connect(dsn=dsn)
    try:
        payload = (
            '{"event":"create","collection":"test","record_id":"01KZEXAMPLE123456789012345",'
            '"account_id":"01KZACCT123456789012345678","data":{"x":1}}'
        )
        await conn.execute("SELECT pg_notify($1, $2)", "lycheebase_events", payload)

        received = await asyncio.wait_for(queue.get(), timeout=5.0)
    finally:
        await conn.close()
        events.unsubscribe(queue)
        await events.stop_postgres_listener()

    assert received["event"] == "create"
    assert received["collection"] == "test"
    assert received["record_id"] == "01KZEXAMPLE123456789012345"
    assert received["data"] == {"x": 1}


async def test_publish_async_notifies_postgres():
    """publish_async fans out both in-process and via NOTIFY."""
    dsn = dsn_from_config(get_config())
    await events.start_postgres_listener(dsn)
    assert events._notify_conn is not None

    queue = events.subscribe()
    try:
        await events.publish_async(
            event="update",
            collection="widgets",
            record_id="01KZREC123456789012345678",
            account_id="01KZACCT123456789012345678",
            data={"name": "x"},
        )

        received = await asyncio.wait_for(queue.get(), timeout=5.0)
    finally:
        events.unsubscribe(queue)
        await events.stop_postgres_listener()

    assert received["event"] == "update"
    assert received["collection"] == "widgets"
    assert received["data"]["name"] == "x"
