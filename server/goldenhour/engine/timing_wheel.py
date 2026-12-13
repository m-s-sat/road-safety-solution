"""Hashed timing wheel for the 60-second and 2-minute countdowns."""

from __future__ import annotations

import logging
import math
import threading
import time
from collections.abc import Callable

log = logging.getLogger(__name__)


class TimerHandle:
    __slots__ = ("target", "fn", "cancelled")

    def __init__(self, target: int, fn: Callable[[], object]) -> None:
        self.target = target
        self.fn = fn
        self.cancelled = False

    def cancel(self) -> None:
        """O(1): the entry is dropped when its slot next comes round."""
        self.cancelled = True


class TimingWheel:
    """Hashed timing wheel (Varghese and Lauck).

    The wheel is a ring of slots; each tick moves one slot. A timer due in t ticks goes in
    slot (now + t) mod n. schedule and cancel are O(1); a tick only looks at one slot. A
    heap would cost O(log n) per timer instead.

    Expired callbacks run after the wheel's lock is released, and the engine's callbacks only
    put work on a shard queue. So the timer thread never holds two locks and never runs case
    code itself.
    """

    def __init__(self, tick_s: float = 0.1, slots: int = 512) -> None:
        self.tick_s = tick_s
        self._slots: list[list[TimerHandle]] = [[] for _ in range(slots)]
        self._now = 0
        self._pending = 0
        self._lock = threading.Lock()  # leaf lock
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def pending(self) -> int:
        return self._pending

    def schedule(self, delay_s: float, fn: Callable[[], object]) -> TimerHandle:
        ticks = max(1, math.ceil(delay_s / self.tick_s))
        with self._lock:
            handle = TimerHandle(self._now + ticks, fn)
            self._slots[handle.target % len(self._slots)].append(handle)
            self._pending += 1
        return handle

    def advance(self, ticks: int = 1) -> int:
        """Move the wheel on by some ticks and run what fell due. Returns how many fired."""
        fired = 0
        for _ in range(ticks):
            with self._lock:
                self._now += 1
                idx = self._now % len(self._slots)
                due: list[TimerHandle] = []
                keep: list[TimerHandle] = []
                for h in self._slots[idx]:
                    if h.cancelled:
                        self._pending -= 1
                    elif h.target <= self._now:
                        due.append(h)
                        self._pending -= 1
                    else:
                        keep.append(h)  # due on a later lap of the wheel
                self._slots[idx] = keep
            for h in due:
                if h.cancelled:
                    continue
                try:
                    h.fn()
                    fired += 1
                except Exception:
                    log.exception("timer callback failed")
        return fired

    def start(self) -> None:
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, name="timer", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(2.0)

    def _run(self) -> None:
        next_at = time.monotonic() + self.tick_s
        while not self._stop.is_set():
            wait = next_at - time.monotonic()
            if wait > 0 and self._stop.wait(wait):
                break
            self.advance(1)
            next_at += self.tick_s
