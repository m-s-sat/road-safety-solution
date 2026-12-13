"""Fan-out of engine events to listeners (the WebSocket hub)."""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from typing import Any

log = logging.getLogger(__name__)

Listener = Callable[[dict[str, Any]], None]


class EventBus:
    """Copy-on-write list of listeners: publish reads it without a lock.

    Listeners must be quick and must not call back into the engine. The WebSocket hub only
    hands the message to the asyncio loop.
    """

    def __init__(self) -> None:
        self._subs: tuple[Listener, ...] = ()
        self._lock = threading.Lock()  # leaf lock, only for subscribe/unsubscribe

    def subscribe(self, fn: Listener) -> Callable[[], None]:
        with self._lock:
            self._subs = (*self._subs, fn)

        def unsubscribe() -> None:
            with self._lock:
                self._subs = tuple(s for s in self._subs if s is not fn)

        return unsubscribe

    def publish(self, kind: str, data: Any) -> None:
        msg = {"kind": kind, "data": data, "now": time.time()}
        for fn in self._subs:
            try:
                fn(msg)
            except Exception:
                log.exception("event listener failed")
