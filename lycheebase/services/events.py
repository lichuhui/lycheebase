"""Realtime event bus for record mutations (PRD M6/M7).

In-process subscribers get events immediately; cross-process scale-out is handled
by Postgres LISTEN/NOTIFY on the ``lycheebase_events`` channel. A single listener
connection is kept alive and forwards remote events into the in-memory bus.
"""

import asyncio
import json
import logging
from typing import Any

logger = logging.getLogger(__name__)

# Bound per subscriber so a slow consumer can't accumulate unbounded memory.
_QUEUE_MAX = 100

_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
_notify_conn: Any = None
_notify_loop: asyncio.AbstractEventLoop | None = None


def publish(event: str, collection: str, record_id: str, account_id: str, data: dict[str, Any]) -> None:
    """Broadcast a record event to all in-process subscribers (drop on full queue)."""
    payload = {
        "event": event,
        "collection": collection,
        "record_id": record_id,
        "account_id": account_id,
        "data": data,
    }
    dead: list[asyncio.Queue[dict[str, Any]]] = []
    for queue in list(_subscribers):
        try:
            queue.put_nowait(payload)
        except asyncio.QueueFull:
            logger.warning("dropping event for slow subscriber")
        except RuntimeError:
            dead.append(queue)
    for queue in dead:
        _subscribers.discard(queue)


async def publish_async(
    event: str, collection: str, record_id: str, account_id: str, data: dict[str, Any]
) -> None:
    """In-process + cross-process publish.

    When the LISTEN connection is live the event is published once, via
    NOTIFY — the local listener forwards it into the in-process bus, so a
    direct in-process publish would double-deliver to same-process
    subscribers. Without a listener (bridge not booted) fall back to the
    in-process bus directly.
    """
    if _notify_conn is not None:
        try:
            payload = json.dumps(
                {
                    "event": event,
                    "collection": collection,
                    "record_id": record_id,
                    "account_id": account_id,
                    "data": data,
                }
            )
            await _notify_conn.execute("SELECT pg_notify($1, $2)", "lycheebase_events", payload)
        except Exception as e:
            logger.warning("Postgres NOTIFY failed: %s", e)
            publish(event, collection, record_id, account_id, data)
    else:
        publish(event, collection, record_id, account_id, data)


def subscribe() -> asyncio.Queue[dict[str, Any]]:
    """Register a subscriber queue (caller owns draining)."""
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=_QUEUE_MAX)
    _subscribers.add(queue)
    return queue


def unsubscribe(queue: asyncio.Queue[dict[str, Any]]) -> None:
    _subscribers.discard(queue)


def sse_format(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"


def _pg_listener(_conn: Any, _pid: int, _channel: str, payload: str) -> None:
    """asyncpg callback (sync) — schedule forwarding into the in-memory bus."""
    try:
        msg = json.loads(payload)
    except Exception as e:
        logger.warning("invalid NOTIFY payload: %s", e)
        return

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return

    loop.call_soon_threadsafe(
        publish,
        msg.get("event", "unknown"),
        msg.get("collection", ""),
        msg.get("record_id", ""),
        msg.get("account_id", ""),
        msg.get("data", {}),
    )


async def start_postgres_listener(dsn: str) -> None:
    """Start a persistent LISTEN connection; no-op if already running in this loop."""
    global _notify_conn, _notify_loop
    loop = asyncio.get_running_loop()
    if _notify_conn is not None:
        if _notify_loop is loop:
            return
        # Connection belongs to a previous (closed) event loop — drop it.
        _discard_conn()
    try:
        import asyncpg

        _notify_conn = await asyncpg.connect(dsn=dsn)
        _notify_loop = loop
        await _notify_conn.add_listener("lycheebase_events", _pg_listener)
        logger.info("Postgres event listener started")
    except Exception as e:
        logger.warning("Postgres event listener failed: %s", e)


def _discard_conn() -> None:
    """Tear down the listener connection without awaiting (loop-agnostic)."""
    global _notify_conn, _notify_loop
    conn, _notify_conn, _notify_loop = _notify_conn, None, None
    if conn is not None:
        try:
            conn.terminate()
        except Exception:
            pass


async def stop_postgres_listener() -> None:
    """Clean up the LISTEN connection."""
    global _notify_conn, _notify_loop
    if _notify_conn is not None:
        try:
            await _notify_conn.remove_listener("lycheebase_events", _pg_listener)
            await _notify_conn.close()
        except Exception:
            # terminate() never blocks, so it always releases the socket.
            try:
                await _notify_conn.terminate()
            except Exception:
                pass
        _notify_conn = None
        _notify_loop = None
