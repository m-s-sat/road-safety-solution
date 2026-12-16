"""Each data structure against a brute-force answer."""

from __future__ import annotations

import math
import random

from goldenhour.engine.cache import LRUCache
from goldenhour.engine.geo import Polyline, haversine_m
from goldenhour.engine.graph import AMBULANCE, LANES, PUBLIC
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
    open_nodes = [n for n in range(g.size) if g.cw[n] not in LANES]  # diversion lanes are shut today
    for _ in range(25):
        s, t = rng.choice(open_nodes), rng.choice(open_nodes)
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


def test_astar_equals_dijkstra_under_random_traffic(engine) -> None:
    g = engine.graph
    rng = random.Random(3)
    w = g.set_weights([b * (1 + 3 * rng.random()) for b in g.free_flow()], "test")
    open_nodes = [n for n in range(g.size) if g.cw[n] not in LANES]
    for _ in range(25):
        s, t = rng.choice(open_nodes), rng.choice(open_nodes)
        dist, _ = g.shortest_tree(s, AMBULANCE, targets={t}, weights=w)
        route = g.astar(s, t, AMBULANCE, w)
        assert route is not None
        assert math.isclose(route.seconds, dist[t], rel_tol=1e-9)
    # Never below free flow, or the A* guide could overestimate.
    low = g.set_weights([b * 0.5 for b in g.free_flow()])
    assert all(x >= b for x, b in zip(low.seconds, g.e_base))


def test_traffic_slot_changes_drive_times(engine) -> None:
    from goldenhour.engine.traffic import build_weights

    g = engine.graph
    src, dst = g.node_at_km(315, "N"), g.node_at_km(365, "N")
    night = g.shortest_tree(src, AMBULANCE, targets={dst}, weights=g.set_weights(build_weights(g, "night"), "night"))[0][dst]
    eve = g.shortest_tree(src, AMBULANCE, targets={dst}, weights=g.set_weights(build_weights(g, "eve"), "eve"))[0][dst]
    assert eve > night * 1.2


def test_closed_road_is_never_on_a_route_and_old_routes_are_not_served(engine) -> None:
    g = engine.graph
    src, dst = g.node_at_km(340, "N"), g.node_at_km(346, "N")
    before = engine.cached_route(src, dst, AMBULANCE)
    assert before is not None and all(g.cw[n] == "N" for n in before.nodes)
    hits = engine.routes.stats()["hits"]

    view = engine.add_roadworks("N", 342, 344, "closed", 30)
    rw = engine.roadworks[view["roadworks"][0]["id"]]
    after = engine.cached_route(src, dst, AMBULANCE)
    assert after is not None
    assert not g.path_edges(after.nodes) & set(rw.edges)  # never through the closed stretch
    assert any(g.cw[n] == "CN" for n in after.nodes)  # diverted onto the lane laid on the other carriageway
    assert after.seconds > before.seconds
    assert engine.routes.stats()["hits"] == hits  # the new weights version missed the cache

    engine.clear_roadworks(rw.id)
    again = engine.cached_route(src, dst, AMBULANCE)
    assert again is not None and math.isclose(again.seconds, before.seconds, rel_tol=1e-9)


def test_a_closure_never_makes_a_trip_faster_and_leaves_no_place_cut_off(engine) -> None:
    """The crossovers of a diversion are not U-turns: crossing over only leads along the
    diversion and back, so closing a road can never open a shortcut."""
    g = engine.graph
    road = [n for n in range(g.size) if g.cw[n] in ("N", "S")]
    rng = random.Random(7)
    sources = rng.sample(road, 12)
    before = {s: g.shortest_tree(s, AMBULANCE)[0] for s in sources}
    for side, a, b in (("N", 343, 346), ("S", 341, 344)):
        view = engine.add_roadworks(side, a, b, "closed", 30)
        for s in sources:
            dist = g.shortest_tree(s, AMBULANCE)[0]
            assert all(dist[t] >= before[s][t] - 1e-6 for t in road)
            assert not any(math.isinf(dist[t]) for t in road)  # a crash inside the work zone is still reached
        engine.clear_roadworks(view["roadworks"][0]["id"])


def test_roadworks_are_checked(engine) -> None:
    import pytest

    with pytest.raises(ValueError):
        engine.add_roadworks("N", 342, 342.2, "closed", 30)  # too short
    with pytest.raises(ValueError):
        engine.add_roadworks("E", 342, 344, "closed", 30)
    engine.add_roadworks("N", 342, 344, "closed", 30)
    with pytest.raises(ValueError):  # traffic from N already uses S there
        engine.add_roadworks("S", 343, 345, "closed", 30)
    assert engine.add_roadworks("S", 343, 345, "slow", 30)["roadworks"]
