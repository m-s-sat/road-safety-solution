"""One private demo world per visitor.

Each browser makes a random session id and sends it with every call (``?s=…``, or the
``x-session`` header). The server runs one Engine per id: its own ambulances, hospitals,
cases, autopilot and live feed. So what one person does on the public demo never shows on
anyone else's screens. A team phone joins the same world by opening a link that carries
the id (the app's "Open on a phone" link).

Worlds that nobody has looked at for ``idle_s`` are stopped. At most ``max_sessions`` run at
once (the free host has 512 MB); when full, the least recently used world with no screen
connected makes room. One world is built ahead in the background, so a new visitor does
not wait the half second (several seconds on a small host) it takes to build one.

Calls without a valid id (old clients, the health check, the SMS webhook) share one world,
named "public".
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from ..engine import Engine
from .hub import Hub

log = logging.getLogger(__name__)

SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
PUBLIC = "public"


class SessionsFull(RuntimeError):
    """Every slot is taken by a world someone is watching right now."""


@dataclass(eq=False)
class Session:
    id: str
    engine: Engine
    hub: Hub
    unsubscribe: Callable[[], None]
    seen: float = field(default_factory=time.monotonic)  # last call or last screen leaving

    @property
    def tag(self) -> str:
        """A short label for logs: never the id itself, which opens the world."""
        return session_tag(self.id)


def session_tag(sid: str) -> str:
    return hashlib.sha1(sid.encode()).hexdigest()[:8]


def session_key(sid: str | None) -> str:
    return sid if sid and SESSION_RE.match(sid) else PUBLIC


class Sessions:
    def __init__(
        self,
        make_engine: Callable[[], Engine],
        loop: asyncio.AbstractEventLoop,
        *,
        isolate: bool = True,
        max_sessions: int = 25,
        idle_s: float = 1800.0,
        build_ahead: bool = True,
    ) -> None:
        self._make = make_engine
        self._loop = loop
        self.isolate = isolate
        self.max_sessions = max(1, max_sessions)
        self.idle_s = idle_s
        self._build_ahead = build_ahead and isolate
        self._lock = threading.Lock()  # leaf lock: the maps below; never held while building
        self._by_id: dict[str, Session] = {}
        self._pending: dict[str, threading.Event] = {}  # worlds being built right now
        self._spare: Engine | None = None
        self._spare_building = False
        self._closed = False

    @classmethod
    def single(cls, engine: Engine, loop: asyncio.AbstractEventLoop) -> Sessions:
        """Everyone shares one given engine (tests, or isolation switched off)."""
        return cls(lambda: engine, loop, isolate=False, idle_s=float("inf"), build_ahead=False)

    # ---- lifecycle ----------------------------------------------------------------------
    def start(self) -> None:
        if self._build_ahead:
            self._refill()
        else:
            self.get(PUBLIC)  # the one shared world starts at once, as before

    def close_all(self) -> None:
        with self._lock:
            self._closed = True
            sessions = list(self._by_id.values())
            self._by_id.clear()
            spare, self._spare = self._spare, None
        for s in sessions:
            self._close(s)
        if spare is not None:
            spare.stop()

    # ---- lookup -------------------------------------------------------------------------
    def get(self, sid: str | None) -> Session:
        """The caller's world, built on first use. Blocks while it is built: call it from a
        worker thread, never from the event loop."""
        key = session_key(sid) if self.isolate else PUBLIC
        while True:
            victim: Session | None = None
            with self._lock:
                if self._closed:
                    raise SessionsFull("The server is shutting down")
                s = self._by_id.get(key)
                if s is not None:
                    s.seen = time.monotonic()
                    return s
                pending = self._pending.get(key)
                mine = pending is None
                if mine:
                    victim = self._make_room()  # may raise SessionsFull
                    pending = self._pending[key] = threading.Event()
            if victim is not None:
                self._close(victim)
            if not mine:
                assert pending is not None
                pending.wait(30)
                continue  # built now (or the build failed, and this call tries again)
            return self._open(key, pending)

    def _make_room(self) -> Session | None:
        """With the lock held: free a slot if all are taken. Returns the world to stop."""
        if len(self._by_id) + len(self._pending) < self.max_sessions:
            return None
        idle = [s for s in self._by_id.values() if s.hub.clients == 0 and s.id != PUBLIC]
        if not idle:
            raise SessionsFull("The demo server is busy with other visitors. Try again in a few minutes.")
        victim = min(idle, key=lambda s: s.seen)
        del self._by_id[victim.id]
        log.info("session %s stopped to make room", victim.tag)
        return victim

    def _open(self, key: str, pending: threading.Event) -> Session:
        session: Session | None = None
        try:
            engine = self._take_spare() or self._make()
            engine.session = session_tag(key)
            hub = Hub(self._loop)
            unsubscribe = engine.bus.subscribe(hub.publish_threadsafe)
            engine.start()
            session = Session(key, engine, hub, unsubscribe)
            log.info("session %s started (%d running)", session.tag, len(self._by_id) + 1)
            return session
        finally:
            with self._lock:
                del self._pending[key]
                if session is not None:
                    self._by_id[key] = session
            pending.set()
            if self._build_ahead:
                self._refill()

    # ---- the world built ahead -----------------------------------------------------------
    def _take_spare(self) -> Engine | None:
        with self._lock:
            spare, self._spare = self._spare, None
            return spare

    def _refill(self) -> None:
        with self._lock:
            if self._spare is not None or self._spare_building or self._closed:
                return
            self._spare_building = True
        threading.Thread(target=self._build_spare, name="session-spare", daemon=True).start()

    def _build_spare(self) -> None:
        engine: Engine | None = None
        try:
            engine = self._make()
        except Exception:
            log.exception("building a spare demo world failed")
        with self._lock:
            self._spare_building = False
            if engine is not None and self._spare is None and not self._closed:
                self._spare, engine = engine, None
        if engine is not None:
            engine.stop()  # not needed after all (never started: stop only frees its pools)

    # ---- upkeep -------------------------------------------------------------------------
    def reap(self) -> int:
        """Stop the worlds nobody has looked at for idle_s. Returns how many were stopped."""
        now = time.monotonic()
        with self._lock:
            old = [s for s in self._by_id.values() if s.hub.clients == 0 and now - s.seen > self.idle_s]
            for s in old:
                del self._by_id[s.id]
        for s in old:
            log.info("session %s idle for %d min: stopped", s.tag, round((now - s.seen) / 60))
            self._close(s)
        return len(old)

    @staticmethod
    def _close(s: Session) -> None:
        try:
            s.unsubscribe()
            s.engine.stop()
        except Exception:
            log.exception("stopping session %s failed", s.tag)

    def stats(self) -> dict[str, Any]:
        with self._lock:
            sessions = list(self._by_id.values())
            spare = self._spare is not None
        return {
            "isolated": self.isolate,
            "running": len(sessions),
            "max": self.max_sessions,
            "live_clients": sum(s.hub.clients for s in sessions),
            "spare_ready": spare,
        }
