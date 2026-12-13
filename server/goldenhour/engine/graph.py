"""Directed road graph with Dijkstra and A*.

Divided highways are two one-way carriageways, so a vehicle on the wrong side must reach a
U-turn or a median emergency gate. Gates are open to ambulances only, which is how the
engine shows what a gate saves.
"""

from __future__ import annotations

import heapq
import math
from bisect import bisect_left
from collections.abc import Iterable
from dataclasses import dataclass
from enum import IntFlag

from .geo import LatLon, haversine_m, rounded
from .spatial import GridIndex


class EdgeKind(IntFlag):
    HIGHWAY = 1
    UTURN = 2
    GATE = 4
    LOCAL = 8


AMBULANCE = EdgeKind.HIGHWAY | EdgeKind.UTURN | EdgeKind.GATE | EdgeKind.LOCAL
PUBLIC = EdgeKind.HIGHWAY | EdgeKind.UTURN | EdgeKind.LOCAL

Edge = tuple[int, float, float, int]  # (to, seconds, metres, kind)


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
    """Adjacency lists, forward and reverse. Built once and then read-only, so any number of
    threads can search it at the same time with no locks."""

    def __init__(self, grid_cell_m: float = 500.0) -> None:
        self.pts: list[LatLon] = []
        self.km: list[float | None] = []
        self.cw: list[str | None] = []  # "N", "S" or None for local roads
        self.adj: list[list[Edge]] = []
        self.radj: list[list[Edge]] = []
        self.edge_count = 0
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
        self, u: int, v: int, kind: EdgeKind, kmh: float, extra_s: float = 0.0, both: bool = False
    ) -> None:
        meters = haversine_m(self.pts[u], self.pts[v])
        mps = kmh / 3.6
        seconds = meters / mps + extra_s
        self.adj[u].append((v, seconds, meters, int(kind)))
        self.radj[v].append((u, seconds, meters, int(kind)))
        self.edge_count += 1
        self._max_mps = max(self._max_mps, mps)
        if both:
            self.add_edge(v, u, kind, kmh, extra_s)

    def freeze(self) -> None:
        grid: GridIndex[int] = GridIndex(self._grid_cell_m, ref_lat=self.pts[0][0])
        for i, p in enumerate(self.pts):
            grid.upsert(i, p)
        self._grid = grid
        for side in ("N", "S"):
            pairs = sorted((k, i) for i, (k, c) in enumerate(zip(self.km, self.cw)) if c == side and k is not None)
            self._km_index[side] = ([k for k, _ in pairs], [i for _, i in pairs])

    @property
    def size(self) -> int:
        return len(self.pts)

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
    ) -> tuple[dict[int, float], dict[int, int]]:
        """Dijkstra with a binary heap and lazy deletion: O((V + E) log V).

        Stops early once every target is settled, or once the frontier passes limit_s.
        reverse=True follows edges backwards, so one run answers "how long from every node
        TO source". The engine uses that to time every candidate ambulance to a crash at
        once instead of searching once per ambulance.

        Returns (seconds, parent). Values for the targets, and any value <= limit_s, are
        final. In a reverse search, parent[v] is the next node from v towards source.
        """
        mask = int(mask)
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
            for v, sec, _m, kind in adj[u]:
                if not kind & mask:
                    continue
                nd = d + sec
                if nd < dist.get(v, math.inf):
                    dist[v] = nd
                    parent[v] = u
                    heapq.heappush(heap, (nd, v))
        return dist, parent

    def astar(self, source: int, target: int, mask: int) -> Route | None:
        """A* for one pair. The guide is straight-line distance at the top speed, which never
        overestimates, so the first time target is popped its time is the best. It looks at
        far fewer nodes than a full Dijkstra."""
        mask = int(mask)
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
            for v, sec, _m, kind in self.adj[u]:
                if not kind & mask:
                    continue
                ng = gu + sec
                if ng < g.get(v, math.inf):
                    g[v] = ng
                    parent[v] = u
                    heapq.heappush(heap, (ng + h(v), ng, v))
        if target not in parent:
            return None
        return self.route_from_tree(parent, target, toward_root=False, mask=mask)

    def route_from_tree(self, parent: dict[int, int], node: int, toward_root: bool, mask: int = int(AMBULANCE)) -> Route:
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
        return self.path(seq, mask)

    def path(self, seq: list[int], mask: int = int(AMBULANCE)) -> Route:
        seconds = meters = 0.0
        for u, v in zip(seq, seq[1:]):
            best = min((e for e in self.adj[u] if e[0] == v and e[3] & mask), key=lambda e: e[1])
            seconds += best[1]
            meters += best[2]
        return Route(tuple(seq), seconds, meters, tuple(self.pts[n] for n in seq))
