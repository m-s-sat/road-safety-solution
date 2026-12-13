"""Bridge from engine threads to WebSocket clients on the asyncio loop."""

from __future__ import annotations

import asyncio
from typing import Any

DROP: dict[str, Any] = {"kind": "drop"}


class Hub:
    """Each client gets a bounded queue.

    Engine threads never touch the queues: publish_threadsafe hands the message to the event
    loop, and fan-out runs on the loop thread only, so no lock is needed. A client too slow
    to keep up is dropped (it reconnects and gets a fresh snapshot) instead of letting
    memory grow.
    """

    def __init__(self, loop: asyncio.AbstractEventLoop, max_queue: int = 500) -> None:
        self._loop = loop
        self._max = max_queue
        self._clients: set[asyncio.Queue[dict[str, Any]]] = set()

    @property
    def clients(self) -> int:
        return len(self._clients)

    def join(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(self._max)
        self._clients.add(q)
        return q

    def leave(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        self._clients.discard(q)

    def publish_threadsafe(self, msg: dict[str, Any]) -> None:
        try:
            self._loop.call_soon_threadsafe(self._fanout, msg)
        except RuntimeError:
            pass  # loop already closed (shutting down)

    def _fanout(self, msg: dict[str, Any]) -> None:
        for q in list(self._clients):
            try:
                q.put_nowait(msg)
            except asyncio.QueueFull:
                self._clients.discard(q)
                q.get_nowait()
                q.put_nowait(DROP)
