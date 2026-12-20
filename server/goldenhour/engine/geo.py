"""Small geometry helpers on (lat, lon) pairs in degrees."""

from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Iterable, Sequence

LatLon = tuple[float, float]

EARTH_RADIUS_M = 6_371_008.8
M_PER_DEG_LAT = 111_320.0


def haversine_m(a: LatLon, b: LatLon) -> float:
    """Great-circle distance in metres."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(h)))


def offset_m(p: LatLon, north_m: float, east_m: float) -> LatLon:
    """Move a point by metres north and east (flat-earth approximation, fine over a few km)."""
    return (
        p[0] + north_m / M_PER_DEG_LAT,
        p[1] + east_m / (M_PER_DEG_LAT * math.cos(math.radians(p[0]))),
    )


def lerp(a: LatLon, b: LatLon, t: float) -> LatLon:
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


def densify(points: Sequence[LatLon], step_m: float) -> list[LatLon]:
    """Add points so that no segment is longer than step_m."""
    out = [points[0]]
    for a, b in zip(points, points[1:]):
        n = max(1, math.ceil(haversine_m(a, b) / step_m))
        out.extend(lerp(a, b, i / n) for i in range(1, n + 1))
    return out


def rounded(p: LatLon) -> list[float]:
    return [round(p[0], 6), round(p[1], 6)]


class Polyline:
    """A path plus prefix sums of its segment lengths.

    point_at(d) is a binary search over the prefix sums, O(log n) per call. The simulator uses
    it to move a vehicle d metres along its route every tick.
    """

    __slots__ = ("points", "cum")

    def __init__(self, points: Iterable[LatLon]) -> None:
        self.points: list[LatLon] = [tuple(p) for p in points]  # type: ignore[misc]
        if not self.points:
            raise ValueError("empty polyline")
        cum = [0.0]
        for a, b in zip(self.points, self.points[1:]):
            cum.append(cum[-1] + haversine_m(a, b))
        self.cum = cum

    @property
    def length(self) -> float:
        return self.cum[-1]

    def _index(self, d: float) -> int:
        return min(len(self.points) - 2, bisect_right(self.cum, d) - 1)

    def point_at(self, d: float) -> LatLon:
        if len(self.points) == 1 or d <= 0:
            return self.points[0]
        if d >= self.length:
            return self.points[-1]
        i = self._index(d)
        seg = self.cum[i + 1] - self.cum[i]
        return lerp(self.points[i], self.points[i + 1], (d - self.cum[i]) / seg if seg else 0.0)

    def progress_of(self, p: LatLon) -> float:
        """Metres along the path to its point nearest p (a plain scan: routes are short)."""
        i = min(range(len(self.points)), key=lambda k: haversine_m(p, self.points[k]))
        return self.cum[i]

    def remaining(self, d: float) -> list[LatLon]:
        """The part of the path still ahead after d metres."""
        if len(self.points) == 1 or d >= self.length:
            return [self.points[-1]]
        if d <= 0:
            return list(self.points)
        return [self.point_at(d), *self.points[self._index(d) + 1 :]]
