"""Demo world: a SIMULATED stretch of NH16 between Vijayawada and Eluru.

The road shape follows NH16 roughly. The chainage (km 314 to ~366), hospitals, ambulance
bases, phones and past crashes are all made up for the demo and are labelled as simulated
in the app. Past crashes follow the national pattern of an evening peak (6 to 9 pm).
"""

from __future__ import annotations

import math
import random
from bisect import bisect_left
from dataclasses import dataclass, field

from .geo import M_PER_DEG_LAT, LatLon, Polyline, densify, offset_m, rounded
from .graph import AMBULANCE, EdgeKind, RoadGraph, Stretch
from .models import Ambulance, Cap, Hospital, PastCrash

NH16_VERTICES: tuple[LatLon, ...] = (
    (16.4975, 80.6570),
    (16.5180, 80.7140),
    (16.5400, 80.7950),
    (16.5880, 80.8870),
    (16.6320, 80.9640),
    (16.6790, 81.0390),
    (16.7120, 81.0930),
)
KM_START = 314.0
STEP_M = 250.0
GAP_M = 9.0  # distance between the two carriageways
HIGHWAY_KMH = 70.0
LOCAL_KMH = 35.0
CONTRA_KMH = 40.0  # two-way traffic on one carriageway during roadworks
CONTRA_LANE_IN_M = 1.5  # the diversion lane runs this far in from the far carriageway's centre line
UTURN_KM = (318.0, 329.0, 336.0, 349.0, 362.0)
GATES = (("G1", 338.0), ("G2", 351.0), ("G3", 359.0))
DEAD_ZONES_KM = ((345.5, 348.5), (356.0, 357.5))
# Where the highway runs through a town (slower in traffic). Simulated, like the rest.
TOWN_KM = ((314.0, 320.0), (359.0, 367.0))
BLACKSPOTS = ((320.5, 0.5), (334.0, 0.6), (341.8, 0.5), (352.4, 0.7), (361.0, 0.5))
# Simulated highway cameras (CCTV) at three blackspots, one per carriageway direction they face.
# Real ones would be NHAI's traffic-management cameras.
CAMERAS = (("CAM-1", 320.5, "N"), ("CAM-2", 341.8, "N"), ("CAM-3", 352.4, "S"))

T, I, C, N, O, B, U = Cap.TRAUMA_TEAM, Cap.ICU, Cap.CT, Cap.NEURO, Cap.ORTHO, Cap.BLOOD, Cap.BURNS

# id, name, kind, km, side, metres off the road, caps, beds total, beds free,
# simulated record (asked, yes, no, expired, said full with beds free, average reply s)
HOSPITALS = (
    ("H-GGH", "General Hospital", "government", 315.5, "S", 2500, T | I | C | N | O | B, 60, 10, (40, 31, 7, 2, 1, 48)),
    ("H-AH", "Area Hospital", "government", 325.0, "N", 1500, T | O | B, 15, 5, (18, 12, 4, 2, 1, 55)),
    ("H-CTC", "City Trauma Centre", "private", 333.5, "S", 1800, T | I | C | O | B, 12, 0, (36, 18, 12, 6, 5, 70)),
    ("H-PVA", "Private Hospital A", "private", 339.0, "N", 1300, T | I | C | B, 10, 2, (22, 17, 4, 1, 0, 35)),
    ("H-CHC", "Community Health Centre", "chc", 343.2, "N", 900, O, 6, 4, (10, 6, 3, 1, 0, 60)),
    ("H-PHC", "Primary Health Centre", "phc", 348.0, "S", 700, Cap(0), 4, 2, (6, 3, 2, 1, 0, 80)),
    ("H-MCH", "Medical College Hospital", "government", 354.0, "N", 2600, T | I | C | N | O | B | U, 40, 6, (52, 44, 6, 2, 0, 41)),
    ("H-DH", "District Hospital", "government", 365.0, "S", 1800, T | I | C | O | B, 20, 3, (30, 22, 5, 3, 1, 66)),
)

# id, km, side, metres off the road
AMBULANCES = (
    ("AMB-03", 316.0, "N", 500),
    ("AMB-09", 324.0, "N", 600),
    ("AMB-07", 331.0, "S", 700),
    ("AMB-12", 346.5, "S", 600),
    ("AMB-15", 355.0, "N", 800),
    ("AMB-21", 363.0, "S", 500),
)


@dataclass
class World:
    graph: RoadGraph
    ambulances: list[Ambulance]
    hospitals: list[Hospital]
    hospital_nodes: dict[str, int]
    gates: list[dict[str, object]]
    dead_zones: list[dict[str, object]]
    road: dict[str, list[list[float]]]
    devices: list[tuple[str, LatLon]]
    history: list[PastCrash]
    km_range: tuple[float, float]
    ref_lat: float
    cameras: list[dict[str, object]] = field(default_factory=list)


def _left_normal(line: list[LatLon], i: int) -> tuple[float, float]:
    """Unit vector (north, east) pointing left of the direction of travel at point i."""
    a, b = line[max(i - 1, 0)], line[min(i + 1, len(line) - 1)]
    north = (b[0] - a[0]) * M_PER_DEG_LAT
    east = (b[1] - a[1]) * M_PER_DEG_LAT * math.cos(math.radians(a[0]))
    n = math.hypot(north, east) or 1.0
    return east / n, -north / n


def build_demo_world(seed: int = 42, grid_cell_m: float = 500.0) -> World:
    rng = random.Random(seed)
    centre = densify(NH16_VERTICES, STEP_M)
    kms = [KM_START + c / 1000 for c in Polyline(centre).cum]

    def idx(km: float) -> int:
        i = bisect_left(kms, km)
        if i == 0:
            return 0
        if i == len(kms):
            return len(kms) - 1
        return i if kms[i] - km < km - kms[i - 1] else i - 1

    g = RoadGraph(grid_cell_m)
    north_ids: list[int] = []
    south_ids: list[int] = []
    for i, p in enumerate(centre):
        ln, le = _left_normal(centre, i)
        # Traffic keeps left: northbound runs on the left (north-west) side.
        north_ids.append(g.add_node(offset_m(p, ln * GAP_M / 2, le * GAP_M / 2), kms[i], "N"))
        south_ids.append(g.add_node(offset_m(p, -ln * GAP_M / 2, -le * GAP_M / 2), kms[i], "S"))
    for i in range(len(centre) - 1):
        mid = (kms[i] + kms[i + 1]) / 2
        stretch = Stretch.TOWN if any(a <= mid <= b for a, b in TOWN_KM) else Stretch.OPEN
        g.add_edge(north_ids[i], north_ids[i + 1], EdgeKind.HIGHWAY, HIGHWAY_KMH, stretch=stretch)
        g.add_edge(south_ids[i + 1], south_ids[i], EdgeKind.HIGHWAY, HIGHWAY_KMH, stretch=stretch)
    for km in UTURN_KM:
        i = idx(km)
        g.add_edge(north_ids[i], south_ids[i], EdgeKind.UTURN, 15, extra_s=45, both=True)
    # The map ends here, the road does not: turn around at both ends so no node is a dead end.
    for i in (0, len(centre) - 1):
        g.add_edge(north_ids[i], south_ids[i], EdgeKind.UTURN, 15, extra_s=45, both=True)
    for _gid, km in GATES:
        i = idx(km)
        g.add_edge(north_ids[i], south_ids[i], EdgeKind.GATE, 15, extra_s=15, both=True)

    def place(km: float, side: str, off_m: float) -> tuple[LatLon, int]:
        """A place beside the road, joined by a local road to its own carriageway only."""
        i = idx(km)
        ln, le = _left_normal(centre, i)
        sign = 1 if side == "N" else -1
        pos = offset_m(centre[i], sign * ln * off_m, sign * le * off_m)
        prev = north_ids[i] if side == "N" else south_ids[i]
        for p in densify([g.pts[prev], pos], 200)[1:]:
            node = g.add_node(p)
            g.add_edge(prev, node, EdgeKind.LOCAL, LOCAL_KMH, both=True)
            prev = node
        return pos, prev

    hospitals: list[Hospital] = []
    hospital_nodes: dict[str, int] = {}
    for hid, name, kind, km, side, off, caps, total, free, rec in HOSPITALS:
        pos, node = place(km, side, off)
        h = Hospital(hid, name, kind, pos, km, side, caps, total, free)
        h.asked, h.yes, h.no, h.expired, h.full_but_free, avg = rec
        h.replies = h.yes + h.no
        h.reply_s_sum = float(avg * h.replies)
        hospitals.append(h)
        hospital_nodes[hid] = node

    ambulances = []
    for aid, km, side, off in AMBULANCES:
        pos, _node = place(km, side, off)
        ambulances.append(Ambulance(aid, pos, km, side))

    # Diversion lanes, closed until roadworks shut a carriageway (see traffic.py). Each side has its
    # own lane on the inner edge of the other carriageway, running its own way, and joined only to
    # its own side by crossovers. Traffic sent across can drive on and cross back, but cannot use
    # the crossover to turn round onto the other side's normal lanes.
    lane_in = GAP_M / 2 - CONTRA_LANE_IN_M
    for side, own in (("N", north_ids), ("S", south_ids)):
        sign = -1 if side == "N" else 1  # the northbound lane is laid on the southbound carriageway
        lane = []
        for i, p in enumerate(centre):
            ln, le = _left_normal(centre, i)
            lane.append(g.add_node(offset_m(p, sign * ln * lane_in, sign * le * lane_in), kms[i], "C" + side))
        for i in range(len(centre) - 1):
            mid = (kms[i] + kms[i + 1]) / 2
            stretch = Stretch.TOWN if any(a <= mid <= b for a, b in TOWN_KM) else Stretch.OPEN
            a, b = (lane[i], lane[i + 1]) if side == "N" else (lane[i + 1], lane[i])
            g.add_edge(a, b, EdgeKind.CONTRA, CONTRA_KMH, stretch=stretch)
        for i in range(len(centre)):  # a temporary crossover can be opened at any point
            g.add_edge(own[i], lane[i], EdgeKind.CONTRA, 15, extra_s=30, both=True)

    g.freeze()

    gates = []
    for gid, km in GATES:
        i = idx(km)
        a, b = south_ids[i], north_ids[i]
        with_gate = g.shortest_tree(a, AMBULANCE, targets={b})[0][b]
        without = g.shortest_tree(a, AMBULANCE & ~EdgeKind.GATE, targets={b})[0][b]
        gates.append({"id": gid, "km": km, "pos": rounded(centre[i]), "saves_s": round(without - with_gate), "cost": None})

    dead_zones = [
        {"from_km": a, "to_km": b, "line": [rounded(p) for p in centre[idx(a) : idx(b) + 1]]} for a, b in DEAD_ZONES_KM
    ]

    cameras = []
    for cid, km, side in CAMERAS:
        node = (north_ids if side == "N" else south_ids)[idx(km)]
        cameras.append({"id": cid, "km": km, "side": side, "pos": rounded(g.pts[node]), "sim": True})

    def random_point_near_road(max_off: float) -> LatLon:
        i = rng.randrange(len(centre))
        ln, le = _left_normal(centre, i)
        off = rng.uniform(-max_off, max_off)
        return offset_m(centre[i], ln * off, le * off)

    devices = [(f"sim-phone-{n:03d}", random_point_near_road(2500)) for n in range(160)]

    hour_weights = [0.6] * 6 + [1.0] * 11 + [2.5, 4.0, 4.0, 4.0, 2.5, 1.2, 0.8]
    history: list[PastCrash] = []
    for _ in range(700):
        if rng.random() < 0.65:
            km, sd = rng.choices(BLACKSPOTS, weights=(3, 2, 4, 3, 2))[0]
            km = min(max(rng.gauss(km, sd), kms[0]), kms[-1])
        else:
            km = rng.uniform(kms[0], kms[-1])
        side = rng.choice("NS")
        node = north_ids[idx(km)] if side == "N" else south_ids[idx(km)]
        hour = rng.choices(range(24), weights=hour_weights)[0]
        history.append(PastCrash(g.pts[node], km, hour))

    road = {
        "N": [rounded(g.pts[n]) for n in north_ids],
        "S": [rounded(g.pts[n]) for n in south_ids],
    }
    return World(
        graph=g,
        ambulances=ambulances,
        hospitals=hospitals,
        hospital_nodes=hospital_nodes,
        gates=gates,
        dead_zones=dead_zones,
        road=road,
        devices=devices,
        history=history,
        km_range=(round(kms[0], 1), round(kms[-1], 1)),
        ref_lat=centre[len(centre) // 2][0],
        cameras=cameras,
    )
