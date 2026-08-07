"""In-process event bus for realtime record notifications (PRD M7).

Record mutations publish typed events; SSE subscribers (``/api/v1/stream``)
receive them within a second. In-memory, single-process — the ceiling is
documented: scale-out needs a Postgres LISTEN/NOTIFY or a broker swap.
"""

import asyncio
import json
import logging
from typing import Any

logger = logging.getLogger(__name__)

# Bound per subscriber so a slow consumer can't accumulate unbounded memory.
_QUEUE_MAX = 100

_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()


def publish(event: str, collection: str, record_id: str, account_id: str, data: dict[str, Any]) -> None:
    """Broadcast a record event to all subscribers (drop on full queue)."""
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


def subscribe() -> asyncio.Queue[dict[str, Any]]:
    """Register a subscriber queue (caller owns draining)."""
    queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=_QUEUE_MAX)
    _subscribers.add(queue)
    return queue


def unsubscribe(queue: asyncio.Queue[dict[str, Any]]) -> None:
    _subscribers.discard(queue)


def sse_format(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload)}\n\n"
