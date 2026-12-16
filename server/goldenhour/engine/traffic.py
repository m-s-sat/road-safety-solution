"""Traffic and roadworks: what turns a free-flow drive time into today's drive time.

    time of an edge = base time x traffic factor (stretch class, time slot) x roadworks factor

Every factor is 1 or more, so the straight-line guide used by A* still never overestimates.
A closed stretch weighs math.inf and no search takes it.

SIMULATED: the traffic factors below are made up for the demo, and the app says so.
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from .graph import EdgeKind, RoadGraph, Stretch

# Same four slots as Planning.
SLOTS: dict[str, tuple[int, int]] = {"night": (0, 6), "morning": (6, 12), "day": (12, 18), "eve": (18, 24)}
IST = timezone(timedelta(hours=5, minutes=30))

TRAFFIC: dict[Stretch, dict[str, float]] = {
    Stretch.OPEN: {"night": 1.0, "morning": 1.15, "day": 1.1, "eve": 1.3},
    Stretch.TOWN: {"night": 1.05, "morning": 1.6, "day": 1.4, "eve": 1.9},
    Stretch.LOCAL: {"night": 1.0, "morning": 1.3, "day": 1.2, "eve": 1.5},
    Stretch.TURN: {"night": 1.0, "morning": 1.0, "day": 1.0, "eve": 1.0},
}
SLOW_FACTOR = 2.0  # roadworks that leave one lane open
WORKS_KINDS = ("slow", "closed")
MIN_WORKS_KM = 0.5
MAX_WORKS_KM = 10.0


def slot_at(t: float) -> str:
    """Time slot for a server time (seconds since 1970), by the clock in India."""
    hour = datetime.fromtimestamp(t, IST).hour
    return next(name for name, (lo, hi) in SLOTS.items() if lo <= hour < hi)


@dataclass(frozen=True, slots=True)
class Roadworks:
    """A stretch of one carriageway that is slow or closed until a given time."""

    id: str
    side: str
    from_km: float
    to_km: float
    kind: str  # "slow" or "closed"
    until: float
    edges: tuple[int, ...]  # highway edges slowed or closed
    opened: tuple[int, ...] = ()  # diversion on the other carriageway, for a closure
    sim: bool = False  # placed by the simulator, not by the operator

    def view(self, points: list[list[float]]) -> dict[str, Any]:
        return {
            "id": self.id,
            "side": self.side,
            "from_km": self.from_km,
            "to_km": self.to_km,
            "kind": self.kind,
            "until": self.until,
            "sim": self.sim,
            "line": points,
        }


def build_weights(graph: RoadGraph, slot: str, works: Iterable[Roadworks] = ()) -> list[float]:
    """Drive time of every edge: O(E) plus the edges under roadworks.

    A closed stretch of one carriageway weighs math.inf. Its traffic moves to the other
    carriageway, which is then driven both ways (the diversion edges open, at their slower
    speed), with crossovers at both ends, as on a real highway under repair."""
    base, stretch = graph.e_base, graph.e_stretch
    contra = int(EdgeKind.CONTRA)
    out = [math.inf if k & contra else b * TRAFFIC[s][slot] for b, s, k in zip(base, stretch, graph.e_kind)]
    for w in works:
        if w.kind == "closed":
            for eid in w.edges:
                out[eid] = math.inf
            for eid in w.opened:
                out[eid] = base[eid] * TRAFFIC[stretch[eid]][slot]
        else:
            for eid in w.edges:
                out[eid] *= SLOW_FACTOR
    return out
