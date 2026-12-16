"""The deadlock-avoidance rules, under real threads."""

from __future__ import annotations

import threading

import pytest

from goldenhour.engine.concurrency import LockOrderError, RankedLock, ShardedExecutor, ordered
from goldenhour.engine.models import Cap, Hospital, transfer_hold


def test_taking_locks_downhill_is_refused() -> None:
    low, high = RankedLock("low", 10), RankedLock("high", 20)
    with high:
        with pytest.raises(LockOrderError):
            low.acquire()
    with low, high:  # uphill is fine
        pass


def test_ordered_sorts_whatever_order_you_pass() -> None:
    a, b = RankedLock("a", 10), RankedLock("b", 20)
    with ordered(b, a):
        pass


def test_opposite_transfers_never_deadlock_and_keep_bed_counts() -> None:
    """The classic deadlock: thread 1 moves beds A->B while thread 2 moves B->A. With naive
    'lock src then dst' this freezes; with ordered() it must finish."""
    h1 = Hospital("H1", "One", "x", (16.6, 80.9), 340, "N", Cap(0), 50, 25)
    h2 = Hospital("H2", "Two", "x", (16.6, 80.9), 341, "N", Cap(0), 50, 25)
    for i in range(20):
        assert h1.try_hold(f"c{i}")
    errors: list[BaseException] = []

    def mover(src: Hospital, dst: Hospital, n: int) -> None:
        try:
            for i in range(n):
                case = f"c{i % 20}"
                if case in src.holds:
                    transfer_hold(src, dst, case)
        except BaseException as exc:  # pragma: no cover - would fail the test below
            errors.append(exc)

    threads = [threading.Thread(target=mover, args=(h1, h2, 3000) if k % 2 else (h2, h1, 3000)) for k in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(10)
    assert not any(t.is_alive() for t in threads), "deadlock: a thread never finished"
    assert not errors
    assert len(h1.holds) + len(h2.holds) == 20  # no hold lost or doubled
    assert (h1.beds_free + len(h1.holds)) + (h2.beds_free + len(h2.holds)) == 25 + 25


def test_sharded_executor_keeps_per_key_order() -> None:
    ex = ShardedExecutor(4)
    ex.start()
    seen: dict[str, list[int]] = {k: [] for k in ("C-1", "C-2", "C-3")}
    futs = [ex.submit(k, seen[k].append, i) for i in range(500) for k in seen]
    for f in futs:
        f.result(2)
    assert all(v == list(range(500)) for v in seen.values())
    ex.stop()


def test_a_shard_may_not_block_on_a_shard() -> None:
    ex = ShardedExecutor(2)
    ex.start()
    fut = ex.submit("C-1", lambda: ex.call("C-2", lambda: 1))
    with pytest.raises(RuntimeError, match="must not block"):
        fut.result(2)
    ex.stop()


def test_two_cases_cannot_take_the_last_bed(engine) -> None:
    """Two crashes at the same spot ask the same nearest hospital. It has one free bed and
    says yes to both at the same moment: the hospital lock lets exactly one case hold it."""
    from .conftest import crash_at

    a = crash_at(engine, 342.0)
    b = crash_at(engine, 342.0)
    hid = a["asks"][0]["hospital_id"]
    assert b["asks"][0]["hospital_id"] == hid
    h = engine.hospitals[hid]
    h.set_beds(1, h.beds_total)
    start = threading.Barrier(2)
    out: dict[str, dict] = {}

    def yes(cid: str) -> None:
        start.wait()
        out[cid] = engine.hospital_reply(hid, cid, True)

    threads = [threading.Thread(target=yes, args=(c["id"],)) for c in (a, b)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(5)
    held = [cid for cid, c in out.items() if c["hospital_id"] == hid]
    assert len(held) == 1 and h.beds_free == 0
    loser = next(c for cid, c in out.items() if cid not in held)
    assert loser["asks"][0]["reason"] == "No free bed when we tried to hold it"
    assert loser["asks"][1]["status"] == "pending" and loser["asks"][1]["hospital_id"] != hid
