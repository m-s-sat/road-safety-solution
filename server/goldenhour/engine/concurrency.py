"""OS-thread building blocks, written so the engine cannot deadlock.

A deadlock needs four things at once (the Coffman conditions): mutual exclusion,
hold-and-wait, no preemption and circular wait. The engine removes two of them.

Circular wait
    Every lock has a fixed rank. A thread may only take locks in rising (rank, id) order.
    RankedLock checks this on every acquire and raises at once (STRICT_LOCK_ORDER), and
    ordered() takes several locks in the right order for you. A cycle of waiting threads
    would need one of them to wait "downhill", which the check forbids.

Hold-and-wait across subsystems
    A case has no lock at all. Each case lives on one shard thread (ShardedExecutor), so its
    events are put in order by a queue, not by a lock (the single-writer principle). The
    timer thread and the I/O pool never run engine code while holding a lock: they only put
    work on a queue. A shard thread may never block waiting on another shard.

As a last line of defence every lock wait has a timeout, so a bug shows up as an error in
the log rather than a frozen server.
"""

from __future__ import annotations

import itertools
import logging
import queue
import threading
import zlib
from collections.abc import Callable, Iterator
from concurrent.futures import Future
from contextlib import contextmanager
from typing import Any

log = logging.getLogger(__name__)
_tls = threading.local()


class LockOrderError(RuntimeError):
    """A thread tried to take a lock out of the global order: a deadlock waiting to happen."""


class LockTimeoutError(RuntimeError):
    """A lock was not free within the timeout. Reported instead of hanging."""


def _held() -> list[RankedLock]:
    stack = getattr(_tls, "held", None)
    if stack is None:
        stack = _tls.held = []
    return stack


class RankedLock:
    """A mutex with a place in one global order.

    Ranks used by the engine (low to high): ambulance 20, hospital 30. Locks of the same
    rank are ordered by creation id, so two hospitals are always locked in the same order.
    """

    strict: bool = True
    timeout_s: float = 2.0
    _ids = itertools.count()

    __slots__ = ("name", "key", "_lock")

    def __init__(self, name: str, rank: int) -> None:
        self.name = name
        self.key = (rank, next(RankedLock._ids))
        self._lock = threading.Lock()

    def acquire(self) -> None:
        held = _held()
        if held and RankedLock.strict and held[-1].key >= self.key:
            top = held[-1]
            raise LockOrderError(f"took {self.name}{self.key} while holding {top.name}{top.key}")
        if not self._lock.acquire(timeout=RankedLock.timeout_s):
            raise LockTimeoutError(f"{self.name} was not free after {RankedLock.timeout_s}s")
        held.append(self)

    def release(self) -> None:
        _held().remove(self)
        self._lock.release()

    def __enter__(self) -> RankedLock:
        self.acquire()
        return self

    def __exit__(self, *exc: object) -> None:
        self.release()


@contextmanager
def ordered(*locks: RankedLock) -> Iterator[None]:
    """Take several locks in the global order and release them in reverse."""
    taken: list[RankedLock] = []
    try:
        for lk in sorted(set(locks), key=lambda lk: lk.key):
            lk.acquire()
            taken.append(lk)
        yield
    finally:
        for lk in reversed(taken):
            lk.release()


class RWLock:
    """Many readers or one writer.

    Writers get preference, so a steady stream of readers cannot starve them. This is a leaf
    lock: code never takes another lock while holding it. It is not re-entrant.
    """

    def __init__(self) -> None:
        self._cond = threading.Condition(threading.Lock())
        self._readers = 0
        self._writer = False
        self._writers_waiting = 0

    @contextmanager
    def read(self) -> Iterator[None]:
        with self._cond:
            while self._writer or self._writers_waiting:
                self._cond.wait()
            self._readers += 1
        try:
            yield
        finally:
            with self._cond:
                self._readers -= 1
                if self._readers == 0:
                    self._cond.notify_all()

    @contextmanager
    def write(self) -> Iterator[None]:
        with self._cond:
            self._writers_waiting += 1
            while self._writer or self._readers:
                self._cond.wait()
            self._writers_waiting -= 1
            self._writer = True
        try:
            yield
        finally:
            with self._cond:
                self._writer = False
                self._cond.notify_all()


_STOP = object()


class ShardedExecutor:
    """N OS threads, one queue each.

    Work for the same key always lands on the same thread, so one case's events run one at
    a time and in order, with no lock on the case. Different cases run in parallel.
    Picking the shard is a crc32 of the key: O(1) and the same in every process.
    """

    def __init__(self, shards: int, name: str = "shard") -> None:
        if shards < 1:
            raise ValueError("need at least one shard")
        self._queues: list[queue.SimpleQueue[Any]] = [queue.SimpleQueue() for _ in range(shards)]
        self._threads = [
            threading.Thread(target=self._worker, args=(i,), name=f"{name}-{i}", daemon=True)
            for i in range(shards)
        ]
        self._started = False

    @property
    def size(self) -> int:
        return len(self._queues)

    def backlog(self) -> list[int]:
        return [q.qsize() for q in self._queues]

    def start(self) -> None:
        if not self._started:
            self._started = True
            for t in self._threads:
                t.start()

    def shard_of(self, key: str) -> int:
        return zlib.crc32(key.encode()) % len(self._queues)

    def submit(self, key: str, fn: Callable[..., Any], *args: Any) -> Future[Any]:
        fut: Future[Any] = Future()
        self._queues[self.shard_of(key)].put((fut, fn, args))
        return fut

    def call(self, key: str, fn: Callable[..., Any], *args: Any, timeout: float = 5.0) -> Any:
        """Run fn on the key's shard and wait for the answer.

        Only for threads outside the pool. A shard waiting on another shard could wait
        forever (A waits on B while B waits on A), so that is refused.
        """
        if getattr(_tls, "shard", None) is not None:
            raise RuntimeError("a shard thread must not block on a shard; use submit()")
        return self.submit(key, fn, *args).result(timeout=timeout)

    def _worker(self, index: int) -> None:
        _tls.shard = index
        q = self._queues[index]
        while True:
            item = q.get()
            if item is _STOP:
                return
            fut, fn, args = item
            if not fut.set_running_or_notify_cancel():
                continue
            try:
                fut.set_result(fn(*args))
            except BaseException as exc:  # handed to whoever waits on the future
                fut.set_exception(exc)

    def stop(self, timeout: float = 2.0) -> None:
        for q in self._queues:
            q.put(_STOP)
        for t in self._threads:
            if t.is_alive():
                t.join(timeout)
