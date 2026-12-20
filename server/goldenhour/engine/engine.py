"""The whole back end behind one object.

Threads (all real OS threads):
  shard-0..N-1  case work. One case always runs on the same shard, so case state needs no
                lock; different cases run in parallel.
  timer         hashed timing wheel. It only puts expired timers on a shard queue.
  sim           demo only: moves ambulances and answers for simulated people.
  io-*          SMS sends and log writes (waiting on the network or the disk).
  API workers   FastAPI's thread pool. They submit to a shard and wait for the answer.

Lock order, low to high: ambulance (20) < hospital (30). Leaf locks (grids, route cache,
event bus, timer wheel, case registry) are never held while taking another lock. See
concurrency.py for why this cannot deadlock.
"""

from __future__ import annotations

import itertools
import logging
import math
import threading
import time
from collections import deque
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from .alerts import NearbyAlerter
from .beds import BedBroker, mins
from .cache import LRUCache
from .concurrency import RankedLock, ShardedExecutor
from .config import EngineConfig
from .dispatch import AmbulanceDispatcher
from .errors import Conflict, NotFound
from .events import EventBus
from .first_aid import FirstAidCards
from .geo import LatLon, Polyline, haversine_m, rounded
from .graph import AMBULANCE, Route
from .models import AmbStatus, Ambulance, Case, CaseStatus, Device, Hospital
from .notify import CaseLog, SmsGateway
from .planning import CoveragePlanner
from .sim import SIM_PHONE, Simulator
from .spatial import GridIndex
from .timing_wheel import TimerHandle, TimingWheel
from .traffic import MAX_WORKS_KM, MIN_WORKS_KM, TRAFFIC, WORKS_KINDS, Roadworks, build_weights, slot_at
from .triage import RULES_VERSION, Answers, triage
from .world import World, build_demo_world

log = logging.getLogger(__name__)

# GPS from a phone riding in an ambulance (test drive)
GPS_STALE_S = 20.0  # no fix for this long: the phone stopped sharing, the simulator drives again
GPS_MAX_OFF_ROAD_M = 2000.0  # a fix farther than this from the simulated road is refused
MAX_DEVICES = 5000  # phones registered for alerts; the oldest real one is forgotten beyond this
MAX_OPEN_REAL = 25  # open real (not simulated) cases at once, so the public demo cannot be flooded
KEEP_CLOSED = 300  # closed cases kept in memory; older ones are dropped (the log file keeps them)
BED_TURNOVER_S = 1800.0  # simulated time a patient keeps a bed before the demo frees it
REPORT_DEDUP_S = 600.0  # a report resent with the same client_id within this long is not a new case


class Engine:
    def __init__(
        self,
        cfg: EngineConfig,
        world: World,
        *,
        sms: SmsGateway | None = None,
        cards: FirstAidCards | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        RankedLock.strict = cfg.strict_lock_order
        RankedLock.timeout_s = cfg.lock_timeout_s
        self.cfg = cfg
        self.world = world
        self.session = ""  # short label of the visitor's private world (api/sessions.py), for logs
        self.graph = world.graph
        self.clock = clock

        self.fleet: dict[str, Ambulance] = {a.id: a for a in world.ambulances}
        self.hospitals: dict[str, Hospital] = {h.id: h for h in world.hospitals}
        self.hosp_nodes = dict(world.hospital_nodes)
        self.amb_grid: GridIndex[str] = GridIndex(cfg.grid_cell_m, world.ref_lat)
        for a in self.fleet.values():
            self.amb_grid.upsert(a.id, a.pos)
        self.hosp_grid: GridIndex[str] = GridIndex(cfg.grid_cell_m, world.ref_lat)
        for h in self.hospitals.values():
            self.hosp_grid.upsert(h.id, h.pos)
        self._registry = threading.Lock()  # leaf lock: case registry, ids, reports, devices
        self.devices: dict[str, Device] = {}
        self.device_grid: GridIndex[str] = GridIndex(cfg.grid_cell_m, world.ref_lat)
        for did, pos in world.devices:
            self._put_device(Device(did, pos))
        # simulated phones never move, so their map dots are listed once here: the device dict
        # grows from API threads and must not be scanned while it changes
        self._sim_phone_pts = [rounded(pos) for did, pos in world.devices if did.startswith(SIM_PHONE)]
        self._recent_reports: dict[str, tuple[str, float]] = {}  # client_id -> (case id, when)
        if (amb := self.fleet.get(cfg.sim_manual_ambulance)) is not None:
            amb.auto = False
        if (hosp := self.hospitals.get(cfg.sim_manual_hospital)) is not None:
            hosp.auto = False

        self.bus = EventBus()
        self.shards = ShardedExecutor(cfg.shards)
        self.wheel = TimingWheel(cfg.tick_s)
        self.io = ThreadPoolExecutor(max_workers=cfg.io_workers, thread_name_prefix="io")
        # key: (from node, to node, edge mask, weights version), so a change of traffic or
        # roadworks never serves an old route
        self.routes: LRUCache[tuple[int, int, int, int], Route] = LRUCache(cfg.route_cache_size)
        self.roadworks: dict[str, Roadworks] = {}
        self._works_ids = itertools.count(1)
        self._weights_lock = threading.Lock()  # leaf lock: roadworks list + weight rebuild
        self._node_at = {p: i for i, p in enumerate(self.graph.pts)}  # route point -> node
        self.sms = sms or SmsGateway()
        self.cards = cards or FirstAidCards.load_default()
        self.case_log = CaseLog(cfg.case_log_path) if cfg.case_log_path else None

        self.cases: dict[str, Case] = {}
        self.reports: deque[dict[str, Any]] = deque(maxlen=100)
        self._ids = itertools.count(1)

        self.dispatcher = AmbulanceDispatcher(self)
        self.beds = BedBroker(self)
        self.alerts = NearbyAlerter(self)
        self.planner = CoveragePlanner(self)
        self.sim: Simulator | None = Simulator(self) if cfg.sim_enabled else None
        self._stopping = threading.Event()
        self.refresh_weights(force=True)

    @classmethod
    def demo(cls, cfg: EngineConfig, **kw: Any) -> Engine:
        return cls(cfg, build_demo_world(cfg.sim_seed), **kw)

    def start(self) -> None:
        self.shards.start()
        self.wheel.start()
        if self.sim:
            self.sim.start()  # its tick also does the upkeep below
        else:
            self._upkeep_thread = threading.Thread(target=self._upkeep, name="upkeep", daemon=True)
            self._upkeep_thread.start()
        log.info("engine started: %d shards, %d road nodes, %d edges", self.shards.size, self.graph.size, self.graph.edge_count)

    def _upkeep(self) -> None:
        """Without the simulator: still end roadworks, change traffic slots and hand back
        ambulances whose phone went quiet."""
        while not self._stopping.wait(1.0):
            try:
                self.expire_gps()
                self.refresh_weights()
            except Exception:
                log.exception("upkeep failed")

    def stop(self) -> None:
        self._stopping.set()
        if self.sim:
            self.sim.stop()
        self.wheel.stop()
        self.shards.stop()
        self.io.shutdown(wait=False, cancel_futures=True)

    # ---- plumbing ----------------------------------------------------------------------
    def after(self, delay_s: float, case_id: str, fn: Callable[..., Any], *args: Any) -> TimerHandle:
        """Run fn(case, *args) on the case's shard after a delay."""
        return self.wheel.schedule(delay_s, lambda: self.shards.submit(case_id, self.run_quiet, case_id, fn, *args))

    @staticmethod
    def cancel(handle: TimerHandle | None) -> None:
        if handle is not None:
            handle.cancel()

    def _case(self, case_id: str) -> Case:
        case = self.cases.get(case_id)
        if case is None:
            raise NotFound(f"No case {case_id}")
        return case

    def _run(self, case_id: str, fn: Callable[..., Any], *args: Any) -> Any:
        """Runs on the case's shard: apply one change, then publish the new view."""
        case = self._case(case_id)
        result = fn(case, *args)
        self._commit(case)
        return case.view if result is None else result

    def run_quiet(self, case_id: str, fn: Callable[..., Any], *args: Any) -> None:
        """Like _run, for timers and the simulator: a late event is simply dropped."""
        try:
            self._run(case_id, fn, *args)
        except (Conflict, NotFound):
            pass
        except Exception:
            log.exception("case %s: %s failed", case_id, getattr(fn, "__name__", fn))

    def _call(self, case_id: str, fn: Callable[..., Any], *args: Any) -> Any:
        """From an API thread: run on the case's shard and wait for the result."""
        self._case(case_id)
        return self.shards.call(case_id, self._run, case_id, fn, *args)

    def _commit(self, case: Case) -> None:
        case.version += 1
        case.view = case.snapshot()  # a new dict each time: readers never see a half-made view
        self.bus.publish("case", case.view)

    def publish_ambulance(self, amb: Ambulance) -> None:
        self.bus.publish("ambulance", amb.view())

    def publish_hospital(self, h: Hospital) -> None:
        self.bus.publish("hospital", h.view())

    def moved(self, amb: Ambulance) -> None:
        self.amb_grid.upsert(amb.id, amb.pos)
        self.publish_ambulance(amb)

    def report(self, kind: str, who: str | None, case_id: str, reason: str) -> None:
        """A decline or a missed reply, for the operator (and NHAI)."""
        entry = {"t": self.clock(), "kind": kind, "who": who, "case_id": case_id, "reason": reason}
        with self._registry:
            self.reports.appendleft(entry)
        self.bus.publish("report", entry)

    def cached_route(self, src: int, dst: int, mask: int) -> Route | None:
        weights = self.graph.weights  # one snapshot for the key and the search
        key = (src, dst, int(mask), weights.version)
        route = self.routes.get(key)
        if route is None:
            route = self.graph.astar(src, dst, mask, weights)
            if route is not None:
                self.routes.put(key, route)
        return route

    # ---- traffic and roadworks -----------------------------------------------------------
    def refresh_weights(self, force: bool = False) -> bool:
        """Rebuild drive times when the time slot changes or roadworks start or end.

        Cheap when nothing changed (one clock read), so the sim thread calls it every tick.
        A new weights version makes every cached route miss. Ambulances whose remaining
        route now crosses a closed stretch are re-routed on their case's shard.
        """
        now = self.clock()
        slot = self.cfg.traffic_slot or slot_at(now)
        g = self.graph
        with self._weights_lock:
            expired = [w for w in self.roadworks.values() if w.until <= now]
            for w in expired:
                del self.roadworks[w.id]
            if not force and not expired and slot == g.weights.slot:
                return False
            before = g.weights.seconds
            after = g.set_weights(build_weights(g, slot, self.roadworks.values()), slot).seconds
        closed = {i for i, s in enumerate(after) if s == math.inf and (not before or before[i] != math.inf)}
        self.bus.publish("traffic", self.traffic_view())
        if closed:
            self._reroute(closed)
        return True

    def traffic_view(self) -> dict[str, Any]:
        g = self.graph
        with self._weights_lock:
            works = sorted(self.roadworks.values(), key=lambda w: (w.side, w.from_km))
        w = g.weights
        return {
            "slot": w.slot,
            "version": w.version,
            "sim": True,
            "factors": {s.value: TRAFFIC[s][w.slot] for s in TRAFFIC} if w.slot else {},
            "roadworks": [
                r.view([list(rounded(g.pts[n])) for n in g.nodes_between(r.side, r.from_km, r.to_km)]) for r in works
            ],
        }

    def add_roadworks(
        self, side: str, from_km: float, to_km: float, kind: str, minutes: float, sim: bool = False
    ) -> dict[str, Any]:
        lo, hi = sorted((float(from_km), float(to_km)))
        km_lo, km_hi = self.world.km_range
        if side not in ("N", "S"):
            raise ValueError("side must be N or S")
        if kind not in WORKS_KINDS:
            raise ValueError(f"kind must be one of {', '.join(WORKS_KINDS)}")
        if lo < km_lo or hi > km_hi:
            raise ValueError(f"km must be between {km_lo:g} and {km_hi:g}")
        if not MIN_WORKS_KM <= hi - lo <= MAX_WORKS_KM:
            raise ValueError(f"A stretch must be {MIN_WORKS_KM:g} to {MAX_WORKS_KM:g} km long")
        if not 1 <= minutes <= 24 * 60:
            raise ValueError("minutes must be between 1 and 1440")
        edges = tuple(self.graph.edges_between(side, lo, hi))
        if not edges:
            raise ValueError("No road between those km marks")
        opened = tuple(self.graph.diversion_for(side, lo, hi)) if kind == "closed" else ()
        until = self.clock() + minutes * 60
        with self._weights_lock:
            facing = [
                w for w in self.roadworks.values()
                if w.kind == "closed" and kind == "closed" and w.side != side and w.from_km < hi and lo < w.to_km
            ]
            if facing:
                raise ValueError(f"The other side is already closed there ({facing[0].id}): traffic is diverted onto this side")
            wid = f"RW-{next(self._works_ids)}"
            self.roadworks[wid] = Roadworks(wid, side, round(lo, 1), round(hi, 1), kind, until, edges, opened, sim)
        log.info("roadworks %s: %s km %.1f-%.1f %s", wid, side, lo, hi, kind)
        self.refresh_weights(force=True)
        return self.traffic_view()

    def clear_roadworks(self, wid: str) -> dict[str, Any]:
        with self._weights_lock:
            if self.roadworks.pop(wid, None) is None:
                raise NotFound(f"No roadworks {wid}")
        self.refresh_weights(force=True)
        return self.traffic_view()

    def _reroute(self, closed: set[int]) -> None:
        """A stretch just closed: move every ambulance whose way ahead crosses it.
        Route points are road node points, so a dict lookup turns them back into nodes."""
        g = self.graph
        for amb in self.fleet.values():
            case_id, leg, points = amb.ahead()
            ahead = [n for p in points if (n := self._node_at.get(p)) is not None]
            if leg is None or len(ahead) < 2 or not (g.path_edges(ahead) & closed):
                continue
            if case_id and leg in ("scene", "hospital"):
                self.shards.submit(case_id, self.run_quiet, case_id, self._reroute_case, amb.id, leg, ahead[0])
            elif leg == "base":
                back = self.cached_route(ahead[0], g.snap(amb.base), AMBULANCE)
                if back is not None:
                    amb.return_to_base(Polyline((amb.pos, *back.points)), back.seconds)
                    self.moved(amb)

    def _reroute_case(self, case: Case, aid: str, leg: str, src: int) -> None:
        amb = self.fleet[aid]
        if amb.case_id != case.id or amb.leg != leg:
            return  # the leg ended meanwhile
        now = self.clock()
        if leg == "scene":
            dst, place = case.node, "the scene"
        else:
            if case.hospital_id is None:
                return
            dst, place = self.hosp_nodes[case.hospital_id], self.hospitals[case.hospital_id].name
        route = self.cached_route(src, dst, AMBULANCE)
        if route is None:  # e.g. on a diversion lane that just closed again: start from the road
            route = self.cached_route(self.graph.snap(amb.pos), dst, AMBULANCE)
        if route is None:
            case.log(now, f"Road closed ahead of {aid} and no other way to {place} · keeps its route")
            return
        points = (amb.pos, *route.points)
        amb.start_leg(case.id, amb.status, Polyline(points), leg, route.seconds)
        if leg == "scene":
            case.route_scene, case.eta_scene_s = points, route.seconds
        else:
            case.route_hospital, case.eta_hospital_s = points, route.seconds
        case.rerouted = {"at": now, "leg": leg, "ambulance_id": aid, "eta_s": round(route.seconds)}
        case.log(now, f"Road closed ahead · {aid} re-routed · {mins(route.seconds)} to {place}")
        self.publish_ambulance(amb)

    def _put_device(self, d: Device) -> None:
        with self._registry:
            self.devices.pop(d.id, None)  # re-insert, so the dict stays oldest-first
            self.devices[d.id] = d
            gone = None
            if len(self.devices) > MAX_DEVICES:
                gone = next((k for k in self.devices if not k.startswith(SIM_PHONE)), None)
                if gone is not None:
                    del self.devices[gone]
        self.device_grid.upsert(d.id, d.pos)
        if gone is not None:
            self.device_grid.remove(gone)

    def _ambulance(self, aid: str) -> Ambulance:
        if aid not in self.fleet:
            raise NotFound(f"No ambulance {aid}")
        return self.fleet[aid]

    def _hospital(self, hid: str) -> Hospital:
        if hid not in self.hospitals:
            raise NotFound(f"No hospital {hid}")
        return self.hospitals[hid]

    # ---- case steps (run on the case's shard) ------------------------------------------
    def _open_case(
        self,
        case_id: str,
        pos: LatLon,
        direction: str | None,
        answers: Answers,
        source: str,
        note: str | None = None,
        sim: bool = False,
    ) -> dict[str, Any]:
        now = self.clock()
        severity, needs, flags = triage(answers)
        node = self.graph.snap(pos, carriageway=direction if direction in ("N", "S") else None)
        case = Case(
            case_id, self.graph.pts[node], pos, node, self.graph.km[node], self.graph.cw[node],
            severity, needs, answers, source, flags, now,
        )
        case.sim = case.sim or sim
        case.demo_spot = self._demo_spot(case)
        with self._registry:
            self.cases[case_id] = case
        kind = "simulated" if case.sim else "live test" if source == "live_test" else "real"
        case.log(now, f"Crash reported ({source}, {kind}) · {severity.value} · {RULES_VERSION}")
        if note:
            case.log(now, note)
        self.dispatcher.start(case)  # ambulance loop ...
        self.beds.start(case)  # ... and hospital loop start together
        self.alerts.alert(case)
        self._commit(case)
        return case.view  # type: ignore[return-value]

    def _demo_spot(self, case: Case) -> LatLon | None:
        """A point 700 m before the crash on its own carriageway (traffic on N runs toward
        higher km, on S toward lower), for the alert phone to stand on in demo mode."""
        if case.km is None:
            return None
        side = case.direction if case.direction in ("N", "S") else "N"
        lo, hi = self.world.km_range
        km = min(max(case.km - 0.7 if side == "N" else case.km + 0.7, lo), hi)
        return self.graph.pts[self.graph.node_at_km(km, side)]

    def arrived(self, case: Case, aid: str, leg: str) -> None:
        now = self.clock()
        amb = self.fleet[aid]
        if leg == "scene" and case.status is CaseStatus.EN_ROUTE:
            case.status = CaseStatus.ON_SCENE
            case.mark("at_scene", now)
            amb.set_status(case.id, AmbStatus.AT_SCENE)
            case.log(now, f"{aid} at the scene")
            if self.sim:
                self.sim.on_scene(case, amb)
        elif leg == "hospital" and case.status is CaseStatus.TO_HOSPITAL:
            self._close(case, amb)
        self.publish_ambulance(amb)

    def onboard_step(self, case: Case) -> None:
        if case.closed:
            raise Conflict("This case is closed")
        if case.ambulance_id is None:
            raise Conflict("No ambulance on this case yet")
        if case.onboard:
            return
        now = self.clock()
        case.onboard = True
        case.mark("patient_on_board", now)
        if case.status is CaseStatus.EN_ROUTE:
            case.mark("at_scene", now)
        if case.hospital_id:
            self.start_hospital_leg(case)
        else:
            case.status = CaseStatus.ON_SCENE
            case.log(now, "Patient on board · waiting for a bed")

    def start_hospital_leg(self, case: Case) -> None:
        amb = self.fleet[case.ambulance_id]  # type: ignore[index]
        hid = case.hospital_id
        assert hid is not None
        # from where the ambulance is now, on today's roads: roadworks may have changed since
        # the bed was held (cached, so this is cheap)
        route = self.cached_route(self.graph.snap(amb.pos), self.hosp_nodes[hid], AMBULANCE)
        if route is None:
            raise Conflict("No road route to the hospital")
        points, seconds = route.points, route.seconds
        case.route_hospital, case.eta_hospital_s = points, seconds
        if not amb.start_leg(case.id, AmbStatus.TO_HOSPITAL, Polyline(points), "hospital", seconds):
            return  # the ambulance has left this case (handed over already): nothing to drive
        case.status = CaseStatus.TO_HOSPITAL
        case.log(self.clock(), f"Driving to {self.hospitals[hid].name} · {mins(seconds)} · pre-alert sent")
        self.publish_ambulance(amb)

    def _arrived_by_hand(self, case: Case) -> None:
        if case.closed:
            raise Conflict("This case is closed")
        if case.ambulance_id is None:
            raise Conflict("No ambulance on this case")
        leg = "hospital" if case.status is CaseStatus.TO_HOSPITAL else "scene"
        self.fleet[case.ambulance_id].clear_route(case.id)
        self.arrived(case, case.ambulance_id, leg)

    def _close(self, case: Case, amb: Ambulance) -> None:
        if case.hospital_id is None:
            raise Conflict("No bed is held for this patient yet")
        now = self.clock()
        h = self.hospitals[case.hospital_id]
        h.admit(case.id)
        amb.free(case.id)
        case.status = CaseStatus.CLOSED
        case.mark("at_hospital", now)
        case.log(now, f"Handed over at {h.name}")
        self.publish_hospital(h)
        # the search state is not needed any more (it is the bulk of a case's memory)
        case.amb_heap, case.amb_tree, case.amb_nodes, case.bed_heap = [], {}, {}, []
        self._prune_closed()
        if self.sim:
            # simulated patients leave after a while, so the demo's beds do not run out
            self.after(BED_TURNOVER_S / self.sim.speed, case.id, self._discharge, h.id)
        if self.case_log:
            record = {
                "session": self.session, "id": case.id, "source": case.source, "severity": case.severity.value,
                "km": case.km,
                "ambulance": case.ambulance_id, "hospital": case.hospital_id,
                "seconds": {k: round(v - case.created_at) for k, v in case.milestones.items()},
                "offers": len(case.offers), "asks": len(case.asks), "helpers": len(case.helpers),
            }
            self.io.submit(self.case_log.write, record)
        if self.sim and not amb.gps_live:
            back = self.cached_route(self.graph.snap(amb.pos), self.graph.snap(amb.base), AMBULANCE)
            if back is not None and back.meters > 0:
                amb.return_to_base(Polyline(back.points), back.seconds)

    def _discharge(self, _case: Case, hid: str) -> None:
        h = self.hospitals[hid]
        h.discharge()
        self.publish_hospital(h)

    def _prune_closed(self) -> None:
        """Forget the oldest closed cases beyond KEEP_CLOSED (the screens show the last 60)."""
        with self._registry:
            closed = [cid for cid, c in self.cases.items() if c.closed]
            for cid in closed[: max(0, len(closed) - KEEP_CLOSED)]:
                del self.cases[cid]

    def _notes(self, case: Case, notes: list[str]) -> None:
        clean = list(dict.fromkeys(n.strip()[:60] for n in notes if n.strip()))[:12]
        case.notes = clean
        case.log(self.clock(), "Crew notes: " + (", ".join(clean) if clean else "cleared"))

    # ---- public commands (any thread except a shard) -----------------------------------
    def report_crash(
        self,
        lat: float,
        lon: float,
        *,
        direction: str | None = None,
        answers: Answers | dict[str, bool | None] | None = None,
        source: str = "report",
        note: str | None = None,
        sim: bool = False,
        client_id: str | None = None,
    ) -> dict[str, Any]:
        """Open a case. A phone resending a queued report (same client_id) gets the case it
        already opened, not a second one. Real cases are capped so the public demo server
        cannot be flooded."""
        with self._registry:
            now = self.clock()
            for k in [k for k, (_, at) in self._recent_reports.items() if now - at > REPORT_DEDUP_S]:
                del self._recent_reports[k]
            seen = self._recent_reports.get(client_id) if client_id else None
            dup = seen[0] if seen is not None else None
            if dup is None:
                if not sim and sum(1 for c in self.cases.values() if not c.closed and not c.sim) >= MAX_OPEN_REAL:
                    raise Conflict("Too many open cases on the demo server. Try again in a few minutes.")
                case_id = f"C-{next(self._ids):04d}"
                if client_id:
                    self._recent_reports[client_id] = (case_id, now)
        if dup is not None:
            return self._wait_view(dup)
        a = answers if isinstance(answers, Answers) else Answers(**(answers or {}))
        try:
            return self.shards.call(case_id, self._open_case, case_id, (lat, lon), direction, a, source, note, sim)
        except Exception:
            if client_id:  # no case was opened: a resend must be tried again, not waited for
                with self._registry:
                    if self._recent_reports.get(client_id, ("",))[0] == case_id:
                        del self._recent_reports[client_id]
            raise

    def _wait_view(self, case_id: str) -> dict[str, Any]:
        """The view of a case another request is opening right now (a resent report)."""
        for _ in range(100):
            case = self.cases.get(case_id)
            if case is not None and case.view is not None:
                return case.view
            time.sleep(0.05)
        raise Conflict("That report is still being opened. Try again.")

    def camera_crash(self, camera_id: str, score: float | None = None, sim: bool = False) -> dict[str, Any]:
        """A crash a highway camera spotted and an operator confirmed. Nobody has answered the
        four questions, so the fixed rules treat it as critical until a person reports more."""
        cam = next((c for c in self.world.cameras if c["id"] == camera_id), None)
        if cam is None:
            raise NotFound(f"No camera {camera_id}")
        lat, lon = cam["pos"]  # type: ignore[misc]
        seen = f" (score {score:.2f})" if score is not None else ""
        who = "simulated, confirmed automatically for the demo" if sim else "confirmed by the operator"
        note = f"Spotted by {camera_id} at km {cam['km']}{seen} · {who}"
        return self.report_crash(lat, lon, direction=str(cam["side"]), source="camera", note=note, sim=sim)

    def live_test_case(self, km: float | None = None, side: str | None = None) -> dict[str, Any]:
        """A real case for the team to play by hand. Unless a place is given, it is put about
        3 km from the team's ambulance (AMB-12), on the spot where AMB-12 is the fastest
        unit, so its driver phone gets the first offer. Nothing answers for AMB-12 or the
        team's hospital desk: a person does."""
        lo, hi = self.world.km_range
        if km is None:
            km, side = self._live_test_spot()
        km = min(max(km, lo), hi)
        side = side if side in ("N", "S") else "N"
        lat, lon = self.graph.pts[self.graph.node_at_km(km, side)]
        desk = self.hospitals.get(self.cfg.sim_manual_hospital)
        note = (
            f"Live test started from the dashboard · {self.cfg.sim_manual_ambulance} and "
            f"{desk.name if desk else 'the hospital desk'} wait for a person to answer"
        )
        return self.report_crash(lat, lon, direction=side, source="live_test", note=note)

    def _live_test_spot(self) -> tuple[float, str]:
        """Where a live test crash goes, so the team gets to play both of its roles: the
        spot nearest to AMB-12 where AMB-12 is the fastest free ambulance AND the team's
        hospital is the nearest one that can treat a critical patient, so it is asked first.
        One Dijkstra per ambulance and per hospital, then a scan of every
        half-km: O((A + H) (V + E) log V + K), about a millisecond here."""
        lo, hi = self.world.km_range
        mine = self.fleet.get(self.cfg.sim_manual_ambulance)
        desk = self.hospitals.get(self.cfg.sim_manual_hospital)
        if mine is None:
            return (lo + hi) / 2, "N"
        g = self.graph
        free = [a for a in self.fleet.values() if a.id == mine.id or a.status is AmbStatus.AVAILABLE]
        from_amb = {a.id: g.shortest_tree(g.snap(a.pos), AMBULANCE)[0] for a in free}
        _sev, needs, _flags = triage(Answers())
        able = [h for h in self.hospitals.values() if h.can_treat(needs)]
        to_hosp = {h.id: g.shortest_tree(self.hosp_nodes[h.id], AMBULANCE, reverse=True)[0] for h in able}
        inf = float("inf")
        best: tuple[float, float, str] | None = None
        fallback: tuple[float, float, str] | None = None
        steps = int((hi - lo) / 0.5)
        for i in range(steps + 1):
            km = lo + i * 0.5
            for side in ("N", "S"):
                node = g.node_at_km(km, side)
                t_mine = from_amb[mine.id].get(node, inf)
                t_other = min((d.get(node, inf) for aid, d in from_amb.items() if aid != mine.id), default=inf)
                if t_mine >= t_other:
                    continue
                margin = t_other - t_mine
                if fallback is None or margin > fallback[0]:
                    fallback = (margin, km, side)
                if desk is None or desk.id not in to_hosp:
                    continue
                t_desk = to_hosp[desk.id].get(node, inf)
                if all(t_desk < d.get(node, inf) for hid, d in to_hosp.items() if hid != desk.id):
                    if best is None or t_mine < best[0]:
                        best = (t_mine, km, side)
        pick = best or fallback
        if pick is None:
            return mine.km, mine.side
        return pick[1], pick[2]

    def open_cases(self, sim_only: bool = False) -> int:
        with self._registry:
            return sum(1 for c in self.cases.values() if not c.closed and (c.sim or not sim_only))

    def publish_sim(self) -> None:
        if self.sim:
            self.bus.publish("sim", self.sim.autopilot.view())

    def set_autopilot(self, on: bool | None = None, every_s: float | None = None, speed: float | None = None) -> dict[str, Any]:
        if self.sim is None:
            raise Conflict("Simulation is off")
        ap = self.sim.set_autopilot(on, every_s, speed)
        self.publish_sim()
        return ap.view()

    def get_case(self, case_id: str) -> dict[str, Any]:
        return self._case(case_id).view  # type: ignore[return-value]

    def ambulance_reply(self, aid: str, case_id: str, accept: bool, reason: str | None = None) -> dict[str, Any]:
        self._ambulance(aid)
        return self._call(case_id, self.dispatcher.respond, aid, accept, reason)

    def hospital_reply(self, hid: str, case_id: str, accept: bool, reason: str | None = None) -> dict[str, Any]:
        self._hospital(hid)
        return self._call(case_id, self.beds.respond, hid, accept, reason)

    def helper_going(self, case_id: str, device_id: str, lat: float, lon: float) -> dict[str, Any]:
        return self._call(case_id, self.alerts.going, device_id, (lat, lon))

    def onboard(self, case_id: str) -> dict[str, Any]:
        return self._call(case_id, self.onboard_step)

    def arrived_by_hand(self, case_id: str) -> dict[str, Any]:
        return self._call(case_id, self._arrived_by_hand)

    def add_notes(self, case_id: str, notes: list[str]) -> dict[str, Any]:
        return self._call(case_id, self._notes, notes)

    def rebook(self, case_id: str) -> dict[str, Any]:
        return self._call(case_id, self.beds.rebook)

    def worse(self, case_id: str) -> dict[str, Any]:
        return self._call(case_id, self.beds.escalate)

    def ambulance_location(self, aid: str, lat: float, lon: float) -> dict[str, Any]:
        """A GPS fix from the phone riding in the ambulance (test drive). Refused if the phone
        is off the simulated highway, which would put the ambulance where no road can route it."""
        amb = self._ambulance(aid)
        p = (lat, lon)
        off_m = min(haversine_m(p, q) for q in self.graph.pts)  # 516 nodes: a plain scan is enough
        if off_m > GPS_MAX_OFF_ROAD_M:
            lo, hi = self.world.km_range
            raise Conflict(
                f"This phone is {off_m / 1000:,.0f} km from the demo highway (NH16 km {lo:g}–{hi:g}). "
                f"GPS sharing works only on that stretch; the simulator keeps driving {aid}."
            )
        leg, case_id = amb.move_to(p, self.clock())
        self.moved(amb)
        if leg in ("scene", "hospital") and case_id:
            self.shards.submit(case_id, self.run_quiet, case_id, self.arrived, aid, leg)
        return amb.view()

    def ambulance_gps_off(self, aid: str) -> dict[str, Any]:
        """The phone stopped sharing (toggle off, or no fix for GPS_STALE_S): the simulator
        takes the ambulance over again from where the phone left it."""
        amb = self._ambulance(aid)
        live, _at, pos, goal = amb.gps_state()
        if not live:
            return amb.view()
        route, seconds, put = None, 0.0, None
        try:
            here = self.graph.snap(pos, max_m=GPS_MAX_OFF_ROAD_M)
            if goal is not None:
                r = self.cached_route(here, self.graph.snap(goal), AMBULANCE)
                if r is not None:
                    route, seconds = Polyline(r.points), r.seconds
        except ValueError:
            put = amb.base  # off the mapped road (an older fix): back to base
        if amb.release_gps(route, seconds, put):
            self.moved(amb)
            log.info("%s: GPS sharing ended, the simulator drives again", aid)
            if goal is None and self.sim and amb.status is AmbStatus.AVAILABLE and haversine_m(amb.pos, amb.base) > 50:
                back = self.cached_route(self.graph.snap(amb.pos), self.graph.snap(amb.base), AMBULANCE)
                if back is not None and back.meters > 0:
                    amb.return_to_base(Polyline(back.points), back.seconds)
                    self.moved(amb)
        return amb.view()

    def expire_gps(self) -> None:
        """Hand ambulances whose phone went quiet back to the simulator (called every tick)."""
        now = self.clock()
        for amb in self.fleet.values():
            live, at, _pos, _goal = amb.gps_state()
            if live and now - at > GPS_STALE_S:
                self.ambulance_gps_off(amb.id)

    def set_beds(self, hid: str, free: int, total: int) -> dict[str, Any]:
        h = self._hospital(hid)
        h.set_beds(free, total)
        self.publish_hospital(h)
        return h.view()

    def register_device(self, device_id: str, lat: float, lon: float, lang: str = "en", phone: str | None = None) -> dict[str, Any]:
        if device_id.startswith(SIM_PHONE):
            raise Conflict("That device id is reserved for the simulator")
        keep = phone if phone and phone in self.sms.allowlist else None
        self._put_device(Device(device_id, (lat, lon), lang, keep))
        # the same answer whether or not the number is a team phone, so nobody can use this
        # to find out which numbers are on the allow-list
        note = "SMS goes only to the team's test phones" if phone else None
        return {"device_id": device_id, "note": note}

    def first_aid(self, severity: str, lang: str = "en") -> dict[str, Any]:
        return self.cards.get(severity, lang)

    def planning(self, slot: str) -> dict[str, Any]:
        return self.planner.plan(slot)

    def simulate_crash(self) -> dict[str, Any]:
        if self.sim is None:
            raise Conflict("Simulation is off")
        return self.sim.random_crash()

    def snapshot(self) -> dict[str, Any]:
        with self._registry:
            cases = list(self.cases.values())[-60:]
            reports = list(self.reports)[:20]
        return {
            "sim": self.cfg.sim_enabled,
            "autopilot": self.sim.autopilot.view() if self.sim else None,
            "manual": {"ambulance": self.cfg.sim_manual_ambulance, "hospital": self.cfg.sim_manual_hospital},
            "sim_phones": self._sim_phone_pts,
            "km_range": list(self.world.km_range),
            "road": self.world.road,
            "gates": self.world.gates,
            "dead_zones": self.world.dead_zones,
            "cameras": self.world.cameras,
            "traffic": self.traffic_view(),
            "ambulances": [a.view() for a in self.fleet.values()],
            "hospitals": [h.view() for h in self.hospitals.values()],
            "cases": [c.view for c in cases if c.view is not None],
            "reports": reports,
            "rules": {
                "ambulance_accept_s": self.cfg.ambulance_accept_timeout_s,
                "hospital_reply_s": self.cfg.hospital_reply_timeout_s,
                "hospital_candidates": self.cfg.hospital_candidates,
                "hospital_one_at_a_time": True,
                "alert_radius_m": self.cfg.alert_radius_m,
                "triage": RULES_VERSION,
            },
        }

    def stats(self) -> dict[str, Any]:
        return {
            "ok": True,
            "sim": self.cfg.sim_enabled,
            "autopilot": self.sim.autopilot.on if self.sim else False,
            "sms_gateway": "online" if self.sms.online else "off",
            "threads": {"shards": self.shards.size, "io": self.cfg.io_workers},
            "shard_backlog": self.shards.backlog(),
            "timers_pending": self.wheel.pending,
            "route_cache": self.routes.stats(),
            "road": {"nodes": self.graph.size, "edges": self.graph.edge_count},
            "cases": len(self.cases),
        }
