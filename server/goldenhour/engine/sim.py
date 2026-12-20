"""Demo simulator: plays every person the demo has no real person for.

Runs on its own thread. Everything it changes goes through the same engine calls a real
phone would use, so the demo exercises the real code paths.

Three kinds of case:
  simulated   made by the simulator (button or autopilot). The simulator plays everyone:
              every driver, every hospital desk, and people nearby who choose to help.
  live test   made with "Start a live test case". The team plays AMB-12 (driver phone)
              and the Medical College Hospital desk; the simulator fills in only for the
              other ambulances and hospitals, and still sends a few simulated helpers.
  real        made by a real person (a phone report, ride mode, a camera the operator
              confirmed). Anyone can make one on the public demo, often with nobody at the
              team's phones, so the simulator stands in for AMB-12 and the hospital desk
              too, but only after TEAM_GRACE_S: a team member holding that phone can still
              answer first. While AMB-12's phone shares GPS, a person is in it: no stand-in.
"""

from __future__ import annotations

import logging
import random
import threading
from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any

from .triage import Answers

if TYPE_CHECKING:
    from .engine import Engine
    from .models import Ambulance, Case, Hospital

log = logging.getLogger(__name__)

AMBULANCE_DECLINE_REASONS = ("Vehicle issue", "Crew on a break", "Too far to reach fast")
HOSPITAL_DECLINE_REASONS = ("CT not working", "No surgeon on duty", "No ICU bed", "Other: blood bank out of O negative")
SIM_PHONE = "sim-phone-"
MAX_HELPER_ROAD_M = 3000.0  # a simulated person goes only if the scene is this close by road
SPEEDS = (1.0, 2.0, 4.0, 8.0)
TEAM_GRACE_S = 20.0  # on a real case, how long the team's own phones get to answer first


@dataclass(frozen=True, slots=True)
class Autopilot:
    """Autopilot settings. Immutable: a change makes a new object, so the sim thread reads
    one consistent set without a lock."""

    on: bool = False
    every_s: float = 45.0  # a new simulated crash this often (real seconds)
    speed: float = 4.0  # how much faster than real life vehicles and helpers move
    max_open: int = 3  # no new crash while this many simulated cases are still open
    next_at: float | None = None  # server time of the next crash
    made: int = 0  # crashes the autopilot has made

    def view(self) -> dict[str, Any]:
        return {
            "on": self.on,
            "every_s": self.every_s,
            "speed": self.speed,
            "max_open": self.max_open,
            "next_at": self.next_at,
            "made": self.made,
        }


class Simulator:
    def __init__(self, engine: Engine) -> None:
        self.e = engine
        self._rng = random.Random(engine.cfg.sim_seed)
        self._rng_lock = threading.Lock()  # leaf lock: shard threads share the generator
        self._ap_lock = threading.Lock()  # leaf lock: read-modify-write of the settings
        self.autopilot = Autopilot(speed=engine.cfg.sim_speed)
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name="sim", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join(2.0)

    @property
    def speed(self) -> float:
        return self.autopilot.speed

    def _run(self) -> None:
        tick = self.e.cfg.sim_tick_s
        while not self._stop.wait(tick):
            try:
                self.step(tick)
                self.e.expire_gps()
                self.e.refresh_weights()  # new time slot, or roadworks that ended
                self.autopilot_tick()
            except Exception:
                log.exception("simulation step failed")

    def step(self, dt: float) -> None:
        e = self.e
        speed = self.speed
        for amb in e.fleet.values():
            moved, leg, case_id = amb.advance(dt, speed)
            if not moved:
                continue
            e.moved(amb)
            if leg in ("scene", "hospital") and case_id:
                e.shards.submit(case_id, e.run_quiet, case_id, e.arrived, amb.id, leg)

    # ---- autopilot -------------------------------------------------------------------
    def set_autopilot(
        self, on: bool | None = None, every_s: float | None = None, speed: float | None = None
    ) -> Autopilot:
        now = self.e.clock()
        with self._ap_lock:
            ap = self.autopilot
            changes: dict[str, Any] = {}
            if every_s is not None:
                changes["every_s"] = float(every_s)
                if ap.next_at is not None:
                    changes["next_at"] = min(ap.next_at, now + every_s)
            if speed is not None:
                changes["speed"] = float(speed)
            if on is not None and on != ap.on:
                changes["on"] = on
                changes["next_at"] = now + 1.0 if on else None  # first crash right away
            self.autopilot = replace(ap, **changes)
            return self.autopilot

    def autopilot_tick(self) -> dict[str, Any] | None:
        """Called every tick on the sim thread. Makes a crash when one is due."""
        ap = self.autopilot
        now = self.e.clock()
        if not ap.on or ap.next_at is None or now < ap.next_at:
            return None
        made = None
        # only its own cases count: real reports on the public demo must not stop it
        if self.e.open_cases(sim_only=True) < ap.max_open:
            made = self.random_crash()
        with self._ap_lock:
            cur = self.autopilot
            if cur.on:  # it may have been switched off meanwhile
                self.autopilot = replace(cur, next_at=now + cur.every_s, made=cur.made + (made is not None))
        self.e.publish_sim()
        return made

    # ---- simulated drivers and hospital desks -----------------------------------------
    def plays(self, case: Case, unit: Ambulance | Hospital) -> bool:
        """Whether the simulator answers for this ambulance or hospital on this case."""
        return self.e.cfg.sim_auto_respond and (unit.auto or case.sim)

    def grace(self, case: Case, unit: Ambulance | Hospital) -> float | None:
        """Extra wait before the simulator answers: 0 for the units it always plays, the
        team's head start for a team unit on a real case, None when only a person may answer
        (a live test case, or AMB-12 while its phone shares GPS)."""
        if not self.e.cfg.sim_auto_respond:
            return None
        if self.plays(case, unit):
            return 0.0
        if case.source == "live_test" or getattr(unit, "gps_live", False):
            return None
        return TEAM_GRACE_S * self.e.cfg.sim_reply_scale

    def on_offer(self, case: Case, amb: Ambulance) -> None:
        wait = self.grace(case, amb)
        if wait is None:
            return
        with self._rng_lock:
            delay = self._rng.uniform(4, 14) * self.e.cfg.sim_reply_scale
            accept = wait > 0 or self._rng.random() < 0.8  # standing in for the team: accept
            reason = self._rng.choice(AMBULANCE_DECLINE_REASONS)
        self.e.after(wait + delay, case.id, self.e.dispatcher.respond, amb.id, accept, None if accept else reason)

    def on_ask(self, case: Case, h: Hospital) -> None:
        wait = self.grace(case, h)
        if wait is None:
            return
        with self._rng_lock:
            delay = self._rng.uniform(6, 40) * self.e.cfg.sim_reply_scale
            roll = self._rng.random()
            reason = self._rng.choice(HOSPITAL_DECLINE_REASONS)
        accept = h.beds_free > 0 and roll < 0.75
        if not accept and h.beds_free <= 0:
            reason = "Full: no bed free"
        self.e.after(wait + delay, case.id, self.e.beds.respond, h.id, accept, None if accept else reason)

    def on_scene(self, case: Case, amb: Ambulance) -> None:
        # pressing "patient on board" twice is harmless, so a team member can still press first
        wait = self.grace(case, amb)
        if wait is not None:
            self.e.after(wait + self.e.cfg.sim_scene_s / self.speed, case.id, self.e.onboard_step)

    # ---- simulated people nearby ------------------------------------------------------
    def on_alert(self, case: Case, device_ids: list[str]) -> None:
        """A few of the simulated phones that got the alert choose to go and help.

        Each one goes through the same "I'm going" call as a real phone, so a route is made
        only for them, never for everyone alerted.
        """
        e = self.e
        sims = []
        for did in sorted(d for d in device_ids if d.startswith(SIM_PHONE)):
            dev = e.devices.get(did)
            if dev is None:
                continue
            # only people with a short trip by road go: across the divider can mean a long
            # detour to the next U-turn, and nobody would drive that to help (cached A*)
            route = e.alerts.route_for(dev.pos, case)
            if route is not None and route.meters <= MAX_HELPER_ROAD_M:
                sims.append(did)
        if not sims:
            return
        with self._rng_lock:
            r = self._rng
            want = sum(r.random() < 0.08 for _ in sims)
            picks = r.sample(sims, min(len(sims), 3, max(1, want)))
            delays = [r.uniform(5, 25) * self.e.cfg.sim_reply_scale for _ in picks]
        for did, delay in zip(picks, delays, strict=True):
            dev = self.e.devices.get(did)
            if dev is not None:
                self.e.after(delay, case.id, self.e.alerts.going, did, dev.pos, True)

    # ---- simulated crashes -------------------------------------------------------------
    def random_crash(self) -> dict[str, Any]:
        """A made-up crash, more likely at a blackspot, found the way real ones are: a phone
        report, a rider's phone in ride mode, or a highway camera. Labelled "simulated"."""
        from .world import BLACKSPOTS

        e = self.e
        lo, hi = e.world.km_range
        with self._rng_lock:
            r = self._rng
            how = r.choices(("report", "detector", "camera"), weights=(5, 2, 3))[0]
            cam = r.choice(e.world.cameras) if e.world.cameras else None
            score = round(r.uniform(0.62, 0.93), 2)
            if r.random() < 0.7:
                km, sd = r.choice(BLACKSPOTS)
                km = min(max(r.gauss(km, sd), lo), hi)
            else:
                km = r.uniform(lo, hi)
            side = r.choice("NS")
            answers = Answers(
                awake=r.random() > 0.25,
                breathing=r.random() > 0.1,
                heavy_bleeding=r.random() < 0.35,
                trapped=r.random() < 0.15,
            )
        if how == "camera" and cam is not None:
            return e.camera_crash(str(cam["id"]), score, sim=True)
        lat, lon = e.graph.pts[e.graph.node_at_km(km, side)]
        if how == "detector":
            note = "Simulated: a rider's phone felt a hard crash and nobody answered “Are you OK?” in 30 s"
            return e.report_crash(lat, lon, direction=side, source="detector", note=note, sim=True)
        note = "Simulated: a person at the scene reported it from their phone"
        return e.report_crash(lat, lon, direction=side, answers=answers, source="report", note=note, sim=True)
