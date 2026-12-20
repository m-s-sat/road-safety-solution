"""Domain objects.

Shared objects (Ambulance, Hospital) guard themselves with a RankedLock: every method takes
the lock, does O(1) work and never calls out while holding it. A Case has no lock: it is
owned by one shard thread, and other threads read only its `view`, a copy swapped in whole
after every change.
"""

from __future__ import annotations

import hashlib
from collections import deque
from dataclasses import asdict, dataclass, field
from enum import IntFlag, StrEnum
from typing import TYPE_CHECKING, Any

from .concurrency import RankedLock, ordered
from .geo import LatLon, Polyline, haversine_m, rounded

if TYPE_CHECKING:
    from .timing_wheel import TimerHandle
    from .triage import Answers

RANK_AMBULANCE = 20
RANK_HOSPITAL = 30
FALLBACK_MPS = 16.7  # 60 km/h


class Cap(IntFlag):
    """What a hospital can treat, as bits. "Can it treat this patient?" is one AND: O(1)."""

    TRAUMA_TEAM = 1
    ICU = 2
    CT = 4
    NEURO = 8
    ORTHO = 16
    BLOOD = 32
    BURNS = 64

    @classmethod
    def parse(cls, names: list[str]) -> Cap:
        out = cls(0)
        for name in names:
            out |= cls[name.upper()]
        return out

    def labels(self) -> list[str]:
        return [str(c.name).lower() for c in Cap if c in self]


class Severity(StrEnum):
    CRITICAL = "critical"
    SERIOUS = "serious"
    MINOR = "minor"


class AmbStatus(StrEnum):
    AVAILABLE = "available"
    OFFERED = "offered"
    TO_SCENE = "to_scene"
    AT_SCENE = "at_scene"
    TO_HOSPITAL = "to_hospital"


class CaseStatus(StrEnum):
    DISPATCHING = "dispatching"
    EN_ROUTE = "en_route"
    ON_SCENE = "on_scene"
    TO_HOSPITAL = "to_hospital"
    CLOSED = "closed"


class OfferStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    EXPIRED = "expired"


class AskStatus(StrEnum):
    PENDING = "pending"
    HELD = "held"
    NO = "no"
    EXPIRED = "expired"
    RELEASED = "released"


# ---- ambulance ----------------------------------------------------------------------
class Ambulance:
    """One vehicle. Its status changes only under its own lock, so two cases can never
    both win it."""

    def __init__(self, id: str, base: LatLon, km: float, side: str) -> None:
        self.id = id
        self.base = base
        self.km = km
        self.side = side
        self.pos: LatLon = base
        self.status = AmbStatus.AVAILABLE
        self.case_id: str | None = None
        self.trail: deque[LatLon] = deque(maxlen=30)  # ring buffer of recent fixes
        self.route: Polyline | None = None
        self.leg: str | None = None  # "scene", "hospital" or "base"
        self.progress_m = 0.0
        self.speed_mps = FALLBACK_MPS
        self.gps_live = False  # a phone is sending this ambulance's position (test drive)
        self.gps_at = 0.0  # engine time of that phone's last fix
        self.auto = True
        self.version = 0
        self.lock = RankedLock(f"ambulance:{id}", RANK_AMBULANCE)

    def try_offer(self, case_id: str) -> bool:
        with self.lock:
            if self.status is not AmbStatus.AVAILABLE:
                return False
            self.status, self.case_id = AmbStatus.OFFERED, case_id
            self.version += 1
            return True

    def withdraw(self, case_id: str) -> None:
        with self.lock:
            if self.status is AmbStatus.OFFERED and self.case_id == case_id:
                self.status, self.case_id = AmbStatus.AVAILABLE, None
                self.version += 1

    def accept(self, case_id: str) -> bool:
        with self.lock:
            if self.status is not AmbStatus.OFFERED or self.case_id != case_id:
                return False
            self.status = AmbStatus.TO_SCENE
            self.version += 1
            return True

    def start_leg(self, case_id: str | None, status: AmbStatus, route: Polyline, leg: str, seconds: float) -> bool:
        """Start driving a leg for this case. False if the ambulance is no longer on it."""
        with self.lock:
            if self.case_id != case_id:
                return False
            self.status, self.route, self.leg, self.progress_m = status, route, leg, 0.0
            self.speed_mps = route.length / seconds if seconds > 0 and route.length > 0 else FALLBACK_MPS
            self.version += 1
            return True

    def return_to_base(self, route: Polyline, seconds: float) -> None:
        with self.lock:
            if self.status is AmbStatus.AVAILABLE:
                self.route, self.leg, self.progress_m = route, "base", 0.0
                self.speed_mps = route.length / seconds if seconds > 0 and route.length > 0 else FALLBACK_MPS
                self.version += 1

    def set_status(self, case_id: str, status: AmbStatus) -> None:
        with self.lock:
            if self.case_id == case_id:
                self.status = status
                self.version += 1

    def clear_route(self, case_id: str) -> None:
        with self.lock:
            if self.case_id == case_id:
                self.route, self.leg = None, None
                self.version += 1

    def ahead(self) -> tuple[str | None, str | None, list[LatLon]]:
        """(case id, leg, route points still ahead) in one read."""
        with self.lock:
            if self.route is None:
                return self.case_id, self.leg, []
            return self.case_id, self.leg, self.route.remaining(self.progress_m)

    def gps_state(self) -> tuple[bool, float, LatLon, LatLon | None]:
        """(gps live, time of last fix, position, end of the current route) in one read."""
        with self.lock:
            return self.gps_live, self.gps_at, self.pos, (self.route.points[-1] if self.route else None)

    def release_gps(self, route: Polyline | None, seconds: float, pos: LatLon | None = None) -> bool:
        """The phone stopped sending: the simulator drives again. route is the way from where
        the phone left the ambulance to where it was going (None keeps the old route); pos puts
        it somewhere else first (back at base when the phone was off the mapped road)."""
        with self.lock:
            if not self.gps_live:
                return False
            self.gps_live = False
            if pos is not None:
                self.pos = pos
            if self.route is not None and route is not None:
                self.route, self.progress_m = route, 0.0
                self.speed_mps = route.length / seconds if seconds > 0 and route.length > 0 else FALLBACK_MPS
            self.version += 1
            return True

    def free(self, case_id: str) -> None:
        with self.lock:
            if self.case_id == case_id:
                self.status, self.case_id, self.route, self.leg = AmbStatus.AVAILABLE, None, None, None
                self.version += 1

    def advance(self, dt_s: float, speedup: float) -> tuple[bool, str | None, str | None]:
        """Simulation: move along the route. Returns (moved, leg it just finished, case id)."""
        with self.lock:
            route = self.route
            if route is None or self.gps_live:
                return False, None, None
            self.progress_m = min(route.length, self.progress_m + self.speed_mps * dt_s * speedup)
            self.pos = route.point_at(self.progress_m)
            self.trail.append(self.pos)
            self.version += 1
            if self.progress_m >= route.length:
                leg, self.route, self.leg = self.leg, None, None
                return True, leg, self.case_id
            return True, None, self.case_id

    def move_to(self, p: LatLon, now: float) -> tuple[str | None, str | None]:
        """A real GPS fix from the driver's phone. Returns (leg finished, case id) if the
        fix is within 60 m of the end of the route."""
        with self.lock:
            self.pos = p
            self.gps_live, self.gps_at = True, now
            self.trail.append(p)
            self.version += 1
            if self.route is not None:
                self.progress_m = max(self.progress_m, self.route.progress_of(p))
            if self.route is not None and haversine_m(p, self.route.points[-1]) < 60:
                leg, self.route, self.leg = self.leg, None, None
                return leg, self.case_id
            return None, None

    def view(self) -> dict[str, Any]:
        with self.lock:
            ahead = self.route.remaining(self.progress_m) if self.route else []
            left_m = (self.route.length - self.progress_m) if self.route else 0.0
            return {
                "id": self.id,
                "v": self.version,
                "pos": rounded(self.pos),
                "base": rounded(self.base),
                "km": round(self.km, 1),
                "status": self.status.value,
                "case_id": self.case_id,
                "leg": self.leg,
                "route": [rounded(p) for p in ahead],
                "eta_s": round(left_m / self.speed_mps) if self.route else None,
                "trail": [rounded(p) for p in self.trail],
                "gps_live": self.gps_live,
                "auto": self.auto,
            }


# ---- hospital -----------------------------------------------------------------------
class Hospital:
    def __init__(
        self,
        id: str,
        name: str,
        kind: str,
        pos: LatLon,
        km: float,
        side: str,
        caps: Cap,
        beds_total: int,
        beds_free: int,
    ) -> None:
        self.id, self.name, self.kind, self.pos, self.km, self.side = id, name, kind, pos, km, side
        self.caps = caps
        self.beds_total, self.beds_free = beds_total, beds_free
        self.holds: set[str] = set()
        self.asked = self.yes = self.no = self.expired = self.full_but_free = 0
        self.reasons: dict[str, int] = {}  # decline reason -> how often
        self.reply_s_sum = 0.0
        self.replies = 0
        self.auto = True
        self.version = 0
        self.lock = RankedLock(f"hospital:{id}", RANK_HOSPITAL)

    def can_treat(self, needs: Cap) -> bool:
        return (needs & ~self.caps) == 0

    def missing(self, needs: Cap) -> Cap:
        return needs & ~self.caps

    # The underscore versions expect the caller to hold self.lock.
    def _hold(self, case_id: str) -> bool:
        if case_id in self.holds:
            return True
        if self.beds_free <= 0:
            return False
        self.beds_free -= 1
        self.holds.add(case_id)
        self.version += 1
        return True

    def _release(self, case_id: str) -> None:
        if case_id in self.holds:
            self.holds.remove(case_id)
            self.beds_free += 1
            self.version += 1

    def try_hold(self, case_id: str) -> bool:
        with self.lock:
            return self._hold(case_id)

    def release(self, case_id: str) -> None:
        with self.lock:
            self._release(case_id)

    def admit(self, case_id: str) -> None:
        """The patient arrived: the held bed is now simply in use."""
        with self.lock:
            self.holds.discard(case_id)
            self.version += 1

    def discharge(self) -> None:
        """A bed in use is free again (the simulator's patients leave after a while)."""
        with self.lock:
            if self.beds_free < self.beds_total:
                self.beds_free += 1
                self.version += 1

    def set_beds(self, free: int, total: int) -> None:
        with self.lock:
            self.beds_total = max(0, total)
            self.beds_free = max(0, min(free, self.beds_total))
            self.version += 1

    def note_ask(self) -> None:
        with self.lock:
            self.asked += 1
            self.version += 1

    def note_reply(self, outcome: str, reply_s: float | None, said_full: bool = False, reason: str | None = None) -> None:
        with self.lock:
            if outcome == "yes":
                self.yes += 1
            elif outcome == "no":
                self.no += 1
                if said_full and self.beds_free > 0:
                    self.full_but_free += 1
                if reason:
                    key = reason.split(":")[0].strip()[:40]  # "Other: lift broken" counts as "Other"
                    self.reasons[key] = self.reasons.get(key, 0) + 1
            else:
                self.expired += 1
            if reply_s is not None:
                self.reply_s_sum += reply_s
                self.replies += 1
            self.version += 1

    def _truth_score(self) -> int | None:
        """Weighted formula, not a model: answered in time 50%, honest "full" 30%, speed 20%."""
        if self.asked < 3:
            return None
        answered = (self.yes + self.no) / self.asked
        honest = 1 - self.full_but_free / self.no if self.no else 1.0
        avg = self.reply_s_sum / self.replies if self.replies else 120.0
        speed = max(0.0, 1 - avg / 120)
        return round(100 * (0.5 * answered + 0.3 * honest + 0.2 * speed))

    def view(self) -> dict[str, Any]:
        with self.lock:
            return {
                "id": self.id,
                "v": self.version,
                "name": self.name,
                "kind": self.kind,
                "pos": rounded(self.pos),
                "km": round(self.km, 1),
                "side": self.side,
                "caps": self.caps.labels(),
                "beds_free": self.beds_free,
                "beds_total": self.beds_total,
                "held": len(self.holds),
                "truth": self._truth_score(),
                "record": {
                    "asked": self.asked,
                    "yes": self.yes,
                    "no": self.no,
                    "expired": self.expired,
                    "full_but_free": self.full_but_free,
                    "reasons": dict(self.reasons),
                    "avg_reply_s": round(self.reply_s_sum / self.replies) if self.replies else None,
                },
                "auto": self.auto,
            }


def transfer_hold(src: Hospital, dst: Hospital, case_id: str) -> bool:
    """Move a held bed from src to dst in one step.

    Both locks are needed, so they are taken in the global order (ordered()), never
    "src then dst". Two opposite moves at the same time therefore cannot deadlock.
    """
    with ordered(src.lock, dst.lock):
        if not dst._hold(case_id):
            return False
        src._release(case_id)
        return True


# ---- case ---------------------------------------------------------------------------
@dataclass(slots=True)
class Offer:
    ambulance_id: str
    eta_s: float
    meters: float
    sent_at: float
    deadline: float
    route: tuple[LatLon, ...]
    status: OfferStatus = OfferStatus.PENDING
    reason: str | None = None
    answered_at: float | None = None

    def view(self, with_route: bool) -> dict[str, Any]:
        return {
            "ambulance_id": self.ambulance_id,
            "eta_s": round(self.eta_s),
            "meters": round(self.meters),
            "sent_at": self.sent_at,
            "deadline": self.deadline,
            "status": self.status.value,
            "reason": self.reason,
            "answered_at": self.answered_at,
            "route": [rounded(p) for p in self.route] if with_route else [],
        }


@dataclass(slots=True)
class Ask:
    hospital_id: str
    name: str
    eta_s: float
    seq: int  # 1 for the first hospital asked on this case, 2 for the next...
    sent_at: float
    deadline: float
    status: AskStatus = AskStatus.PENDING
    reason: str | None = None
    answered_at: float | None = None

    def view(self) -> dict[str, Any]:
        return {
            "hospital_id": self.hospital_id,
            "name": self.name,
            "eta_s": round(self.eta_s),
            "seq": self.seq,
            "sent_at": self.sent_at,
            "deadline": self.deadline,
            "status": self.status.value,
            "reason": self.reason,
            "answered_at": self.answered_at,
        }


def anon_id(device_id: str) -> str:
    """Helpers are shown by a short hash, never by their device id."""
    return "helper-" + hashlib.sha1(device_id.encode()).hexdigest()[:6]


@dataclass(slots=True)
class Helper:
    id: str
    pos: LatLon
    route: tuple[LatLon, ...]
    meters: float
    seconds: float
    at: float
    sim: bool = False  # a simulated person; a real person's position is never tracked
    arrive_at: float | None = None  # simulated people only: when they reach the scene
    arrived: bool = False

    def view(self, full: bool = False) -> dict[str, Any]:
        """full: for the person's own phone. Everyone else sees a real person only roughly
        (about 100 m) and without their route; simulated people are shown exactly."""
        exact = full or self.sim
        return {
            "id": self.id,
            "pos": rounded(self.pos) if exact else (round(self.pos[0], 3), round(self.pos[1], 3)),
            "route": [rounded(p) for p in self.route] if exact else [],
            "meters": round(self.meters),
            "seconds": round(self.seconds),
            "at": self.at,
            "sim": self.sim,
            "arrive_at": self.arrive_at,
            "arrived": self.arrived,
        }


class Case:
    """One crash. Owned by a single shard thread: only that thread changes it."""

    def __init__(
        self,
        id: str,
        pos: LatLon,
        reported_pos: LatLon,
        node: int,
        km: float | None,
        direction: str | None,
        severity: Severity,
        needs: Cap,
        answers: Answers,
        source: str,
        flags: list[str],
        created_at: float,
    ) -> None:
        self.id = id
        self.pos = pos
        self.reported_pos = reported_pos
        self.node = node
        self.km = km
        self.direction = direction
        self.severity = severity
        self.needs = needs
        self.answers = answers
        self.source = source
        self.sim = source == "simulated"  # made by the simulator, which then plays everyone
        self.flags = flags
        self.created_at = created_at
        self.status = CaseStatus.DISPATCHING
        self.ambulance_id: str | None = None
        self.hospital_id: str | None = None
        self.offers: list[Offer] = []
        self.asks: list[Ask] = []
        self.notes: list[str] = []
        self.helpers: dict[str, Helper] = {}
        self.alerted = 0
        self.onboard = False
        self.route_scene: tuple[LatLon, ...] = ()
        self.route_hospital: tuple[LatLon, ...] = ()
        self.eta_scene_s: float | None = None
        self.eta_hospital_s: float | None = None
        self.skipped: dict[str, Any] | None = None
        self.rerouted: dict[str, Any] | None = None  # last time a closed road changed the route
        self.milestones: dict[str, float] = {}
        self.timeline: deque[tuple[float, str]] = deque(maxlen=40)
        # working state of the two loops (never sent to clients)
        self.amb_heap: list[tuple[float, str]] = []
        self.amb_tried: set[str] = set()
        self.amb_tree: dict[int, int] = {}
        self.amb_nodes: dict[str, int] = {}
        self.offer_timer: TimerHandle | None = None
        self.bed_heap: list[tuple[float, float, str]] = []  # (order, eta, hospital): nearest first
        self.bed_seq = 0  # number of the request now open (or last sent)
        self.bed_declined: set[str] = set()  # said no or stayed silent: not asked again
        self.bed_origin: int | None = None  # where the hospital drive times were measured from
        self.bed_timer: TimerHandle | None = None
        # where the nearby-alert phone stands in demo mode: on the road before the crash
        self.demo_spot: LatLon | None = None
        self.version = 0
        self.view: dict[str, Any] | None = None

    @property
    def closed(self) -> bool:
        return self.status is CaseStatus.CLOSED

    def log(self, t: float, text: str) -> None:
        self.timeline.append((t, text))

    def mark(self, name: str, t: float) -> None:
        self.milestones.setdefault(name, t)

    def pending_offer(self) -> Offer | None:
        if self.offers and self.offers[-1].status is OfferStatus.PENDING:
            return self.offers[-1]
        return None

    def pending_ask(self, hospital_id: str | None = None) -> Ask | None:
        """The one open bed request, if any (and if it went to that hospital)."""
        if self.asks:
            a = self.asks[-1]
            if a.status is AskStatus.PENDING and a.seq == self.bed_seq and hospital_id in (None, a.hospital_id):
                return a
        return None

    def held_ask(self) -> Ask | None:
        for a in self.asks:
            if a.status is AskStatus.HELD:
                return a
        return None

    def snapshot(self) -> dict[str, Any]:
        pending = self.pending_offer()
        return {
            "id": self.id,
            "v": self.version,
            "sim": self.sim,
            "created_at": self.created_at,
            "status": self.status.value,
            "pos": rounded(self.pos),
            "reported_pos": rounded(self.reported_pos),
            "km": None if self.km is None else round(self.km, 1),
            "direction": self.direction,
            "severity": self.severity.value,
            "needs": self.needs.labels(),
            "flags": list(self.flags),
            "source": self.source,
            "answers": asdict(self.answers),
            "ambulance_id": self.ambulance_id,
            "hospital_id": self.hospital_id,
            "offers": [o.view(with_route=o is pending) for o in self.offers],
            "asks": [a.view() for a in self.asks],
            "route_scene": [rounded(p) for p in self.route_scene],
            "eta_scene_s": None if self.eta_scene_s is None else round(self.eta_scene_s),
            "route_hospital": [rounded(p) for p in self.route_hospital],
            "eta_hospital_s": None if self.eta_hospital_s is None else round(self.eta_hospital_s),
            "skipped": self.skipped,
            "rerouted": self.rerouted,
            "alerted": self.alerted,
            "demo_spot": rounded(self.demo_spot) if self.demo_spot else None,
            "helpers": [h.view() for h in self.helpers.values()],
            "notes": list(self.notes),
            "onboard": self.onboard,
            "milestones": dict(self.milestones),
            "timeline": [{"t": t, "text": s} for t, s in self.timeline],
        }


@dataclass(slots=True)
class Device:
    """A phone that asked for alerts. Only team test phones may carry a number."""

    id: str
    pos: LatLon
    lang: str = "en"
    phone: str | None = None


@dataclass(slots=True)
class PastCrash:
    pos: LatLon
    km: float
    hour: int


@dataclass(slots=True)
class Report:
    """A decline or no-answer, reported to the operator (and NHAI)."""

    t: float
    kind: str
    who: str | None
    case_id: str
    reason: str
    extra: dict[str, Any] = field(default_factory=dict)
