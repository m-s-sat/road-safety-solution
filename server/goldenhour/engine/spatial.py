"""Uniform-grid spatial index for points that move often (ambulances, phones, road nodes)."""

from __future__ import annotations

import heapq
import itertools
import math
from collections.abc import Callable, Hashable, Iterator
from typing import Generic, TypeVar

from .concurrency import RWLock
from .geo import M_PER_DEG_LAT, LatLon, haversine_m

K = TypeVar("K", bound=Hashable)


class GridIndex(Generic[K]):
    """Spatial hash: the map is cut into square cells of cell_m metres.

    * upsert / remove: O(1). Moving an ambulance only touches two cells.
    * within(r): O(cells in the circle + points in them), not O(all points).
    * nearest(k): visits rings of cells outward and stops as soon as no unvisited cell can
      beat the k-th best, keeping the best k in a bounded max-heap: O(k log k + cells seen).

    Readers share the grid and writers get it alone (RWLock). Cells are square at ref_lat,
    which is accurate enough over one state.
    """

    def __init__(self, cell_m: float = 1000.0, ref_lat: float = 16.5) -> None:
        self.cell_m = float(cell_m)
        self._dlat = cell_m / M_PER_DEG_LAT
        self._dlon = cell_m / (M_PER_DEG_LAT * math.cos(math.radians(ref_lat)))
        self._cells: dict[tuple[int, int], dict[K, LatLon]] = {}
        self._where: dict[K, tuple[int, int]] = {}
        self._bbox: list[int] | None = None  # imin, imax, jmin, jmax (only grows)
        self._rw = RWLock()

    def __len__(self) -> int:
        return len(self._where)

    def _cell(self, p: LatLon) -> tuple[int, int]:
        return (math.floor(p[0] / self._dlat), math.floor(p[1] / self._dlon))

    def upsert(self, key: K, p: LatLon) -> None:
        c = self._cell(p)
        with self._rw.write():
            old = self._where.get(key)
            if old is not None and old != c:
                bucket = self._cells[old]
                del bucket[key]
                if not bucket:
                    del self._cells[old]
            self._cells.setdefault(c, {})[key] = p
            self._where[key] = c
            b = self._bbox
            if b is None:
                self._bbox = [c[0], c[0], c[1], c[1]]
            else:
                b[0], b[1] = min(b[0], c[0]), max(b[1], c[0])
                b[2], b[3] = min(b[2], c[1]), max(b[3], c[1])

    def remove(self, key: K) -> None:
        with self._rw.write():
            c = self._where.pop(key, None)
            if c is not None:
                bucket = self._cells[c]
                del bucket[key]
                if not bucket:
                    del self._cells[c]

    def within(self, center: LatLon, radius_m: float) -> list[tuple[float, K]]:
        """Every point within radius_m, nearest first."""
        ci, cj = self._cell(center)
        r = math.ceil(radius_m / self.cell_m)
        out: list[tuple[float, K]] = []
        with self._rw.read():
            for i in range(ci - r, ci + r + 1):
                for j in range(cj - r, cj + r + 1):
                    bucket = self._cells.get((i, j))
                    if not bucket:
                        continue
                    for key, p in bucket.items():
                        d = haversine_m(center, p)
                        if d <= radius_m:
                            out.append((d, key))
        out.sort(key=lambda t: t[0])
        return out

    def nearest(
        self,
        center: LatLon,
        k: int = 1,
        max_m: float = math.inf,
        accept: Callable[[K], bool] | None = None,
    ) -> list[tuple[float, K]]:
        """The k nearest points (optionally only those accept() likes), nearest first."""
        ci, cj = self._cell(center)
        best: list[tuple[float, int, K]] = []  # max-heap by distance (negated)
        tie = itertools.count()
        with self._rw.read():
            if self._bbox is None or k <= 0:
                return []
            imin, imax, jmin, jmax = self._bbox
            last = max(ci - imin, imax - ci, cj - jmin, jmax - cj, 0)
            if math.isfinite(max_m):
                last = min(last, math.ceil(max_m / self.cell_m) + 1)
            for r in range(last + 1):
                for cell in _ring(ci, cj, r):
                    bucket = self._cells.get(cell)
                    if not bucket:
                        continue
                    for key, p in bucket.items():
                        if accept is not None and not accept(key):
                            continue
                        d = haversine_m(center, p)
                        if d > max_m:
                            continue
                        if len(best) < k:
                            heapq.heappush(best, (-d, next(tie), key))
                        elif d < -best[0][0]:
                            heapq.heapreplace(best, (-d, next(tie), key))
                # Anything in ring r+1 or beyond is at least r cells away.
                if len(best) == k and -best[0][0] <= r * self.cell_m:
                    break
        return sorted(((-nd, key) for nd, _, key in best), key=lambda t: t[0])


def _ring(ci: int, cj: int, r: int) -> Iterator[tuple[int, int]]:
    """Cells on the square ring at Chebyshev distance r from (ci, cj)."""
    if r == 0:
        yield (ci, cj)
        return
    for i in range(ci - r, ci + r + 1):
        yield (i, cj - r)
        yield (i, cj + r)
    for j in range(cj - r + 1, cj + r):
        yield (ci - r, j)
        yield (ci + r, j)
