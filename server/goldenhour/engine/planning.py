"""Hotspots and ambulance rotation for one time-of-day slot."""

from __future__ import annotations

import heapq
import math
from collections import defaultdict
from typing import TYPE_CHECKING, Any

from .cache import LRUCache
from .geo import M_PER_DEG_LAT, haversine_m, rounded
from .graph import AMBULANCE, Weights
from .traffic import build_weights

if TYPE_CHECKING:
    from .engine import Engine

SLOTS: dict[str, tuple[int, int]] = {"night": (0, 6), "morning": (6, 12), "day": (12, 18), "eve": (18, 24)}
RULE = "An ambulance moves only if its home area can still be reached within {mins} min."


def _bits_weight(mask: int, weights: list[float]) -> float:
    total = 0.0
    while mask:
        low = mask & -mask
        total += weights[low.bit_length() - 1]
        mask ^= low
    return total


class CoveragePlanner:
    """Kernel density for hotspots, then greedy maximum coverage for where ambulances wait.

    * Hotspots: every past crash adds a Gaussian bump to nearby 500 m cells. The top cells
      come from a heap (heapq.nlargest), one per 1.5 km stretch of road.
    * Reach: one Dijkstra per waiting point that stops at 10 minutes. What it reaches is
      kept as a bitset (a Python int), so "how much new ground does this add" is an AND/NOT
      plus a sum over the new bits.
    * Greedy maximum coverage is within 63% of the best possible and runs in
      O(moves x ambulances x hotspots). OR-Tools can replace it for the exact answer.
    * Drive times use that slot's (simulated) traffic, without today's roadworks, which
      are temporary. So the result depends only on the slot and is cached per slot (LRU).
    """

    def __init__(self, engine: Engine) -> None:
        self.e = engine
        self._cache: LRUCache[str, dict[str, Any]] = LRUCache(8)

    def plan(self, slot: str) -> dict[str, Any]:
        if slot not in SLOTS:
            raise ValueError(f"slot must be one of {', '.join(SLOTS)}")
        result = self._cache.get(slot)
        if result is None:
            result = self._compute(slot)
            self._cache.put(slot, result)
        return result

    def hotspots(self, slot: str, k: int = 6) -> list[dict[str, Any]]:
        e = self.e
        g = e.graph
        lo, hi = SLOTS[slot]
        pts = [c for c in e.world.history if lo <= c.hour < hi]
        cell, sigma = 500.0, 450.0
        dlat = cell / M_PER_DEG_LAT
        dlon = cell / (M_PER_DEG_LAT * math.cos(math.radians(e.world.ref_lat)))
        density: defaultdict[tuple[int, int], float] = defaultdict(float)
        for c in pts:
            ci, cj = math.floor(c.pos[0] / dlat), math.floor(c.pos[1] / dlon)
            for di in range(-2, 3):
                for dj in range(-2, 3):
                    key = (ci + di, cj + dj)
                    centre = ((key[0] + 0.5) * dlat, (key[1] + 0.5) * dlon)
                    d = haversine_m(c.pos, centre)
                    density[key] += math.exp(-(d * d) / (2 * sigma * sigma))
        out: list[dict[str, Any]] = []
        for key, w in heapq.nlargest(k * 6, density.items(), key=lambda kv: kv[1]):
            centre = ((key[0] + 0.5) * dlat, (key[1] + 0.5) * dlon)
            node = g.snap(centre, carriageway="N")
            km = g.km[node] or 0.0
            if any(abs(km - o["km"]) < 1.5 for o in out):
                continue
            count = sum(1 for c in pts if abs(c.km - km) <= 1.0)
            out.append({"id": f"HS{len(out) + 1}", "pos": rounded(g.pts[node]), "km": round(km, 1), "node": node, "weight": w, "crashes": count})
            if len(out) == k:
                break
        total = sum(h["weight"] for h in out) or 1.0
        for h in out:
            h["share"] = round(100 * h["weight"] / total)
        return out

    def _compute(self, slot: str) -> dict[str, Any]:
        e = self.e
        g = e.graph
        limit = e.cfg.cover_limit_s
        traffic = Weights(-1, tuple(build_weights(g, slot)), slot)
        hs = self.hotspots(slot)
        nodes = [h["node"] for h in hs]
        weights = [h["weight"] for h in hs]
        total = sum(weights) or 1.0
        memo: dict[int, int] = {}

        def reach(node: int) -> int:
            if node not in memo:
                dist, _ = g.shortest_tree(node, AMBULANCE, targets=set(nodes), limit_s=limit, weights=traffic)
                memo[node] = sum(1 << i for i, n in enumerate(nodes) if dist.get(n, math.inf) <= limit)
            return memo[node]

        ambs = sorted(e.fleet.values(), key=lambda a: a.id)
        plan = {a.id: g.snap(a.base) for a in ambs}
        home_zone: dict[str, set[int]] = {}
        for a in ambs:
            dist, _ = g.shortest_tree(plan[a.id], AMBULANCE, reverse=True, limit_s=limit, weights=traffic)
            home_zone[a.id] = {n for n, d in dist.items() if d <= limit}

        def covered(p: dict[str, int], skip: str | None = None) -> int:
            m = 0
            for aid, node in p.items():
                if aid != skip:
                    m |= reach(node)
            return m

        before = covered(plan)
        current = before
        moves: list[dict[str, Any]] = []
        moved: set[str] = set()
        for _ in range(len(ambs)):
            best: tuple[float, str, int, int] | None = None
            for a in ambs:
                if a.id in moved:
                    continue
                others = covered(plan, skip=a.id)
                home_ok_elsewhere = any(plan[o] in home_zone[a.id] for o in plan if o != a.id)
                for i, post in enumerate(nodes):
                    new = others | reach(post)
                    gain = _bits_weight(new, weights) - _bits_weight(current, weights)
                    if gain <= 1e-9:
                        continue
                    if post not in home_zone[a.id] and not home_ok_elsewhere:
                        continue
                    if best is None or gain > best[0]:
                        best = (gain, a.id, i, new)
            if best is None:
                break
            gain, aid, i, new = best
            plan[aid] = nodes[i]
            moved.add(aid)
            current = new
            moves.append({
                "ambulance_id": aid,
                "to": hs[i]["id"],
                "to_km": hs[i]["km"],
                "to_pos": hs[i]["pos"],
                "from_pos": rounded(e.fleet[aid].base),
                "gain_pct": round(100 * gain / total),
            })

        return {
            "slot": slot,
            "hotspots": [{k: v for k, v in h.items() if k not in ("node", "weight")} for h in hs],
            "coverage_before": round(100 * _bits_weight(before, weights) / total),
            "coverage_after": round(100 * _bits_weight(current, weights) / total),
            "moves": moves,
            "limit_min": round(limit / 60),
            "rule": RULE.format(mins=round(limit / 60)),
            "sim": True,
        }
