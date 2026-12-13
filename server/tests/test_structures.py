"""Each data structure against a brute-force answer."""

from __future__ import annotations

import math
import random

from goldenhour.engine.cache import LRUCache
from goldenhour.engine.geo import Polyline, haversine_m
from goldenhour.engine.graph import AMBULANCE, PUBLIC
from goldenhour.engine.spatial import GridIndex
from goldenhour.engine.timing_wheel import TimingWheel


def test_grid_within_and_nearest_match_brute_force() -> None:
    rng = random.Random(1)
    grid: GridIndex[int] = GridIndex(cell_m=700, ref_lat=16.6)
    pts = {i: (16.5 + rng.random() * 0.2, 80.7 + rng.random() * 0.3) for i in range(800)}
    for i, p in pts.items():
        grid.upsert(i, p)
    for i in range(0, 800, 3):  # move a third of them
        pts[i] = (16.5 + rng.random() * 0.2, 80.7 + rng.random() * 0.3)
        grid.upsert(i, pts[i])
    for _ in range(40):
        c = (16.5 + rng.random() * 0.2, 80.7 + rng.random() * 0.3)
        brute = sorted((haversine_m(c, p), i) for i, p in pts.items())
        assert [k for _, k in grid.within(c, 2000)] == [i for d, i in brute if d <= 2000]
        assert [k for _, k in grid.nearest(c, k=5)] == [i for _, i in brute[:5]]
        odd = [i for _, i in brute if i % 2][:3]
        assert [k for _, k in grid.nearest(c, k=3, accept=lambda k: k % 2 == 1)] == odd


def test_astar_equals_dijkstra_and_gates_are_ambulance_only(engine) -> None:
    g = engine.graph
    rng = random.Random(2)
    for _ in range(25):
        s, t = rng.randrange(g.size), rng.randrange(g.size)
        dist, _ = g.shortest_tree(s, AMBULANCE, targets={t})
        route = g.astar(s, t, AMBULANCE)
        assert route is not None
        assert math.isclose(route.seconds, dist[t], rel_tol=1e-9)
    # Crossing at a median gate: an ambulance may use it, the public must find a U-turn.
    gate = engine.world.gates[0]
    s = g.node_at_km(gate["km"], "S")
    n = g.node_at_km(gate["km"], "N")
    amb = g.astar(s, n, AMBULANCE)
    pub = g.astar(s, n, PUBLIC)
    assert amb is not None and pub is not None
    assert gate["saves_s"] > 0
    assert abs((pub.seconds - amb.seconds) - gate["saves_s"]) < 1


def test_reverse_tree_gives_drive_order_routes(engine) -> None:
    g = engine.graph
    crash = g.node_at_km(342, "N")
    amb_node = g.snap(engine.fleet["AMB-12"].pos)
    dist, parent = g.shortest_tree(crash, AMBULANCE, targets={amb_node}, reverse=True)
    route = g.route_from_tree(parent, amb_node, toward_root=True)
    assert route.nodes[0] == amb_node and route.nodes[-1] == crash
    assert math.isclose(route.seconds, dist[amb_node], rel_tol=1e-9)


def test_timing_wheel_fires_in_order_and_cancel_works() -> None:
    wheel = TimingWheel(tick_s=1.0, slots=8)  # small wheel: timers lap it
    fired: list[str] = []
    wheel.schedule(3, lambda: fired.append("a"))
    b = wheel.schedule(5, lambda: fired.append("b"))
    wheel.schedule(20, lambda: fired.append("c"))  # 2.5 laps
    b.cancel()
    wheel.advance(4)
    assert fired == ["a"]
    wheel.advance(16)
    assert fired == ["a", "c"]
    assert wheel.pending == 0


def test_lru_evicts_least_recent() -> None:
    c: LRUCache[str, int] = LRUCache(2)
    c.put("a", 1)
    c.put("b", 2)
    assert c.get("a") == 1  # a is now most recent
    c.put("c", 3)
    assert c.get("b") is None and c.get("a") == 1 and c.get("c") == 3


def test_polyline_point_at_is_on_the_path() -> None:
    line = Polyline([(16.0, 80.0), (16.0, 80.01), (16.01, 80.01)])
    assert line.point_at(0) == (16.0, 80.0)
    assert line.point_at(line.length) == (16.01, 80.01)
    mid = line.point_at(line.cum[1])
    assert math.isclose(mid[0], 16.0) and math.isclose(mid[1], 80.01)
    assert line.remaining(line.cum[1] + 1)[-1] == (16.01, 80.01)
