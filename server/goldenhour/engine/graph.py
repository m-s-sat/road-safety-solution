"""Directed road graph with Dijkstra and A*.

Divided highways are two one-way carriageways, so a vehicle on the wrong side must reach a
U-turn or a median emergency gate. Gates are open to ambulances only, which is how the
engine shows what a gate saves.

Drive times are not fixed. Every edge has an id, and the time to drive it is read from a
weight array (base time x traffic x roadworks, see traffic.py). A change of traffic or
roadworks builds a new array and swaps one reference, so the graph itself stays read-only
and any number of threads can search it with no locks. A search reads the array once at
the start and uses that snapshot to the end.
"""

from __future__ import annotations

import heapq
import math
from bisect import bisect_left, bisect_right
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from enum import IntFlag, StrEnum

from .geo import LatLon, haversine_m, rounded
from .spatial import GridIndex


class EdgeKind(IntFlag):
    HIGHWAY = 1
    UTURN = 2
    GATE = 4
    LOCAL = 8
    CONTRA = 16  # roadworks diversion lane and its crossovers: shut unless a carriageway is closed


class Stretch(StrEnum):
    """What kind of road an edge is on. Traffic is set per stretch class and time slot."""

    OPEN = "open"  # highway between towns
    TOWN = "town"  # highway through a town
    LOCAL = "local"  # side roads to hospitals and ambulance bases
    TURN = "turn"  # U-turns and median gates


# Diversion lanes: "CN" carries northbound traffic on the southbound carriageway, "CS" the reverse.
LANES = ("CN", "CS")

AMBULANCE = EdgeKind.HIGHWAY | EdgeKind.UTURN | EdgeKind.GATE | EdgeKind.LOCAL | EdgeKind.CONTRA
PUBLIC = EdgeKind.HIGHWAY | EdgeKind.UTURN | EdgeKind.LOCAL | EdgeKind.CONTRA

Edge = tuple[int, float, float, int, int]  # (to, base seconds, metres, kind, edge id)


@dataclass(frozen=True, slots=True)
class Weights:
    """Drive time of every edge, by edge id. Immutable: a change makes a new one.

    version goes up by one with each change, so caches can tell an old route from a new one.
    math.inf marks a closed edge: a search never takes it.
    """

    version: int
    seconds: tuple[float, ...]
    slot: str | None = None


@dataclass(frozen=True, slots=True)
class Route:
    nodes: tuple[int, ...]
    seconds: float
    meters: float
    points: tuple[LatLon, ...]

    def view(self) -> dict[str, object]:
        return {
            "points": [rounded(p) for p in self.points],
            "seconds": round(self.seconds),
            "meters": round(self.meters),
        }


class RoadGraph:
    """Adjacency lists, forward and reverse. Built once and then read-only (only the weight
    snapshot is swapped), so any number of threads can search it at the same time."""

    def __init__(self, grid_cell_m: float = 500.0) -> None:
        self.pts: list[LatLon] = []
        self.km: list[float | None] = []
        self.cw: list[str | None] = []  # "N", "S" or None for local roads
        self.adj: list[list[Edge]] = []
        self.radj: list[list[Edge]] = []
        # per edge, indexed by edge id
        self.e_src: list[int] = []
        self.e_dst: list[int] = []
        self.e_base: list[float] = []
        self.e_kind: list[int] = []
        self.e_stretch: list[Stretch] = []
        self.weights = Weights(0, ())
        self._grid_cell_m = grid_cell_m
        self._grid: GridIndex[int] | None = None
        self._km_index: dict[str, tuple[list[float], list[int]]] = {}
        self._max_mps = 1.0

    # ---- building -------------------------------------------------------------------
    def add_node(self, p: LatLon, km: float | None = None, cw: str | None = None) -> int:
        self.pts.append(p)
        self.km.append(km)
        self.cw.append(cw)
        self.adj.append([])
        self.radj.append([])
        return len(self.pts) - 1

    def add_edge(
        self,
        u: int,
        v: int,
        kind: EdgeKind,
        kmh: float,
        extra_s: float = 0.0,
        both: bool = False,
        stretch: Stretch | None = None,
    ) -> None:
        meters = haversine_m(self.pts[u], self.pts[v])
        mps = kmh / 3.6
        seconds = meters / mps + extra_s
        eid = len(self.e_base)
        if stretch is None:
            stretch = {EdgeKind.LOCAL: Stretch.LOCAL, EdgeKind.HIGHWAY: Stretch.OPEN}.get(kind, Stretch.TURN)
        self.e_src.append(u)
        self.e_dst.append(v)
        self.e_base.append(seconds)
        self.e_kind.append(int(kind))
        self.e_stretch.append(stretch)
        self.adj[u].append((v, seconds, meters, int(kind), eid))
        self.radj[v].append((u, seconds, meters, int(kind), eid))
        self._max_mps = max(self._max_mps, mps)
        if both:
            self.add_edge(v, u, kind, kmh, extra_s, stretch=stretch)

    def freeze(self) -> None:
        grid: GridIndex[int] = GridIndex(self._grid_cell_m, ref_lat=self.pts[0][0])
        for i, p in enumerate(self.pts):
            if self.cw[i] not in LANES:  # nothing snaps onto a diversion lane: it is shut most days
                grid.upsert(i, p)
        self._grid = grid
        for side in ("N", "S", *LANES):
            pairs = sorted((k, i) for i, (k, c) in enumerate(zip(self.km, self.cw)) if c == side and k is not None)
            self._km_index[side] = ([k for k, _ in pairs], [i for _, i in pairs])
        self.weights = Weights(0, tuple(self.free_flow()))

    @property
    def size(self) -> int:
        return len(self.pts)

    @property
    def edge_count(self) -> int:
        return len(self.e_base)

    # ---- weights --------------------------------------------------------------------
    def free_flow(self) -> list[float]:
        """Base drive times with no traffic. Diversion edges stay closed."""
        return [math.inf if k & EdgeKind.CONTRA else b for b, k in zip(self.e_base, self.e_kind)]

    def set_weights(self, seconds: Sequence[float], slot: str | None = None) -> Weights:
        """Swap in new drive times. Never lower than the base time: A* relies on that.

        One reference assignment, which is atomic in CPython: a search that already started
        keeps the snapshot it read, a new search sees the new one. Only the engine calls
        this, from one place at a time (see Engine.refresh_weights).
        """
        if len(seconds) != len(self.e_base):
            raise ValueError("one weight per edge")
        w = Weights(self.weights.version + 1, tuple(max(s, b) for s, b in zip(seconds, self.e_base)), slot)
        self.weights = w
        return w

    def nodes_between(self, side: str, from_km: float, to_km: float) -> list[int]:
        """Carriageway nodes between two km marks, in km order. Binary search: O(log n + k)."""
        kms, ids = self._km_index[side]
        lo, hi = min(from_km, to_km), max(from_km, to_km)
        return ids[bisect_left(kms, lo) : bisect_right(kms, hi)]

    def edges_between(self, side: str, from_km: float, to_km: float) -> list[int]:
        """Highway edges on one carriageway with both ends between two km marks."""
        inside = set(self.nodes_between(side, from_km, to_km))
        return [
            eid
            for n in inside
            for (v, _s, _m, kind, eid) in self.adj[n]
            if kind & EdgeKind.HIGHWAY and v in inside
        ]

    def diversion_for(self, side: str, from_km: float, to_km: float) -> list[int]:
        """Edges that open when one carriageway is closed between two km marks: that side's own
        diversion lane on the other carriageway, plus crossovers at every node of the stretch.
        The lane runs one way and joins only its own side, so through traffic crosses over at
        the start and back at the end and cannot turn round there; an ambulance can still reach
        a crash inside the work zone from the lane beside it."""
        zone = set(self.nodes_between(side, from_km, to_km)) | set(self.nodes_between("C" + side, from_km, to_km))
        return [
            eid
            for n in zone
            for (v, _s, _m, kind, eid) in self.adj[n]
            if kind & EdgeKind.CONTRA and v in zone
        ]

    # ---- lookups --------------------------------------------------------------------
    def snap(self, p: LatLon, carriageway: str | None = None, max_m: float = 20_000) -> int:
        """Nearest road node, optionally on one carriageway. Grid ring search, not a scan."""
        if self._grid is None:
            raise RuntimeError("call freeze() first")
        accept = None if carriageway is None else (lambda n: self.cw[n] == carriageway)
        hit = self._grid.nearest(p, k=1, max_m=max_m, accept=accept)
        if not hit:
            raise ValueError("That point is not near the mapped road")
        return hit[0][1]

    def node_at_km(self, km: float, carriageway: str) -> int:
        """Node nearest a chainage on one carriageway: binary search, O(log n)."""
        kms, ids = self._km_index[carriageway]
        i = bisect_left(kms, km)
        if i == 0:
            return ids[0]
        if i == len(kms):
            return ids[-1]
        return ids[i] if kms[i] - km < km - kms[i - 1] else ids[i - 1]

    # ---- search ---------------------------------------------------------------------
    def shortest_tree(
        self,
        source: int,
        mask: int,
        targets: Iterable[int] | None = None,
        reverse: bool = False,
        limit_s: float = math.inf,
        weights: Weights | None = None,
    ) -> tuple[dict[int, float], dict[int, int]]:
        """Dijkstra with a binary heap and lazy deletion: O((V + E) log V).

        Stops early once every target is settled, or once the frontier passes limit_s.
        reverse=True follows edges backwards, so one run answers "how long from every node
        TO source". The engine uses that to time every candidate ambulance to a crash at
        once instead of searching once per ambulance.

        Edge times come from the weight snapshot (the current one unless given). A closed
        edge weighs math.inf, so it never improves a distance and is never taken.

        Returns (seconds, parent). Values for the targets, and any value <= limit_s, are
        final. In a reverse search, parent[v] is the next node from v towards source.
        """
        mask = int(mask)
        w = (weights or self.weights).seconds
        adj = self.radj if reverse else self.adj
        dist: dict[int, float] = {source: 0.0}
        parent: dict[int, int] = {source: -1}
        remaining = set(targets) if targets is not None else None
        heap: list[tuple[float, int]] = [(0.0, source)]
        while heap:
            d, u = heapq.heappop(heap)
            if d > dist.get(u, math.inf):
                continue  # stale heap entry
            if d > limit_s:
                break
            if remaining is not None:
                remaining.discard(u)
                if not remaining:
                    break
            for v, _base, _m, kind, eid in adj[u]:
                if not kind & mask:
                    continue
                nd = d + w[eid]
                if nd < dist.get(v, math.inf):
                    dist[v] = nd
                    parent[v] = u
                    heapq.heappush(heap, (nd, v))
        return dist, parent

    def astar(self, source: int, target: int, mask: int, weights: Weights | None = None) -> Route | None:
        """A* for one pair. The guide is straight-line distance at the top speed. Every
        weight is at least the free-flow time, so the guide never overestimates and the
        first time target is popped its time is the best. It looks at far fewer nodes than
        a full Dijkstra."""
        mask = int(mask)
        snap = weights or self.weights
        w = snap.seconds
        goal = self.pts[target]
        top = self._max_mps

        def h(n: int) -> float:
            return haversine_m(self.pts[n], goal) / top

        g: dict[int, float] = {source: 0.0}
        parent: dict[int, int] = {source: -1}
        heap: list[tuple[float, float, int]] = [(h(source), 0.0, source)]
        while heap:
            _f, gu, u = heapq.heappop(heap)
            if u == target:
                break
            if gu > g.get(u, math.inf):
                continue
            for v, _base, _m, kind, eid in self.adj[u]:
                if not kind & mask:
                    continue
                ng = gu + w[eid]
                if ng < g.get(v, math.inf):
                    g[v] = ng
                    parent[v] = u
                    heapq.heappush(heap, (ng + h(v), ng, v))
        if target not in parent:
            return None
        return self.route_from_tree(parent, target, toward_root=False, mask=mask, weights=snap)

    def route_from_tree(
        self,
        parent: dict[int, int],
        node: int,
        toward_root: bool,
        mask: int = int(AMBULANCE),
        weights: Weights | None = None,
    ) -> Route:
        """Walk a search tree from node to its root.

        toward_root=True for reverse-search trees (the walk already runs in driving order);
        False for forward trees (the walk is reversed).
        """
        seq: list[int] = []
        n = node
        while n != -1:
            seq.append(n)
            n = parent[n]
        if not toward_root:
            seq.reverse()
        return self.path(seq, mask, weights)

    def path(self, seq: list[int], mask: int = int(AMBULANCE), weights: Weights | None = None) -> Route:
        w = (weights or self.weights).seconds
        seconds = meters = 0.0
        for u, v in zip(seq, seq[1:]):
            best = min((e for e in self.adj[u] if e[0] == v and e[3] & mask), key=lambda e: w[e[4]])
            seconds += w[best[4]]
            meters += best[2]
        return Route(tuple(seq), seconds, meters, tuple(self.pts[n] for n in seq))

    def path_edges(self, seq: Sequence[int]) -> set[int]:
        """Ids of every edge (in either direction of travel) joining consecutive nodes."""
        out: set[int] = set()
        for u, v in zip(seq, seq[1:]):
            out.update(e[4] for e in self.adj[u] if e[0] == v)
        return out
