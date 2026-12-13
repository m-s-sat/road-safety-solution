"""Hospital loop, run at the same time as the ambulance loop."""

from __future__ import annotations

import heapq
from typing import TYPE_CHECKING

from .dispatch import mins
from .errors import Conflict
from .graph import AMBULANCE
from .models import Ask, AskStatus, Cap, Case, Severity, transfer_hold

if TYPE_CHECKING:
    from .engine import Engine


class BedBroker:
    """How a bed is found.

    1. One forward Dijkstra from the crash gives the drive time to every nearby hospital.
    2. Keep the 10 nearest (heapq.nsmallest, O(n log 10)), then only those that can treat
       the injury: a capability bitmask, one AND each.
    3. Ask 3 at once with a 2-minute window, then the next 3.
    4. Hold the nearest "yes". If a nearer one says yes later, the hold moves there in one
       atomic step (transfer_hold, locks taken in order) and the farther one is released.
    5. Done when the held bed is the nearest still possible: no nearer ask is still pending.
    """

    def __init__(self, engine: Engine) -> None:
        self.e = engine

    def start(self, case: Case, *, origin: int | None = None, exclude: frozenset[str] = frozenset()) -> None:
        e = self.e
        cfg = e.cfg
        origin = case.node if origin is None else origin
        near = e.hosp_grid.nearest(case.pos, k=cfg.hospital_candidates * 2, accept=lambda hid: hid not in exclude)
        nodes = {hid: e.hosp_nodes[hid] for _, hid in near}
        dist, parent = e.graph.shortest_tree(origin, AMBULANCE, targets=set(nodes.values()))
        ranked = heapq.nsmallest(
            cfg.hospital_candidates, ((dist[n], hid) for hid, n in nodes.items() if n in dist)
        )
        capable = [(eta, hid) for eta, hid in ranked if e.hospitals[hid].can_treat(case.needs)]

        case.skipped = None
        if ranked and ranked[0][1] not in {hid for _, hid in capable}:
            h = e.hospitals[ranked[0][1]]
            case.skipped = {
                "id": h.id,
                "name": h.name,
                "eta_s": round(ranked[0][0]),
                "missing": h.missing(case.needs).labels(),
            }
        if not capable:
            capable = sorted(ranked, key=lambda t: (-int(e.hospitals[t[1]].caps & case.needs).bit_count(), t[0]))
            case.log(e.clock(), "No nearby hospital has everything needed · asking the closest matches")

        case.bed_plan, case.bed_cursor = capable, 0
        case.hosp_tree, case.hosp_nodes = parent, nodes
        self._ask_batch(case)

    def _ask_batch(self, case: Case) -> None:
        e = self.e
        size = e.cfg.hospital_batch_size
        batch = case.bed_plan[case.bed_cursor : case.bed_cursor + size]
        case.bed_cursor += len(batch)
        now = e.clock()
        if not batch:
            case.log(now, "No hospital said yes · operator to phone hospitals")
            e.report("hospital", None, case.id, "no bed found")
            return
        case.bed_batch += 1
        timeout = e.cfg.hospital_reply_timeout_s
        for eta, hid in batch:
            h = e.hospitals[hid]
            h.note_ask()
            case.asks.append(Ask(hid, h.name, eta, case.bed_batch, now, now + timeout))
            e.publish_hospital(h)
        case.bed_timer = e.after(timeout, case.id, self.window_closed, case.bed_batch)
        names = ", ".join(e.hospitals[hid].name for _, hid in batch)
        case.log(now, f"Bed request to {names} · {round(timeout / 60)} min to reply")
        if e.sim:
            for _, hid in batch:
                e.sim.on_ask(case, e.hospitals[hid])

    def respond(self, case: Case, hid: str, accept: bool, reason: str | None = None) -> None:
        ask = case.pending_ask(hid)
        if ask is None:
            raise Conflict("This bed request has closed")
        e = self.e
        now = e.clock()
        h = e.hospitals[hid]
        ask.answered_at = now
        reply_s = now - ask.sent_at
        if not accept:
            ask.status, ask.reason = AskStatus.NO, reason or "Full"
            h.note_reply("no", reply_s, said_full=ask.reason.lower().startswith("full"))
            case.log(now, f"{h.name}: no ({ask.reason}) · reported")
            e.report("hospital", hid, case.id, ask.reason)
        else:
            h.note_reply("yes", reply_s)
            held = case.held_ask()
            if held is None:
                if h.try_hold(case.id):
                    ask.status = AskStatus.HELD
                    case.log(now, f"{h.name}: yes · bed held")
                else:
                    ask.status, ask.reason = AskStatus.NO, "No free bed when we tried to hold it"
            elif ask.eta_s < held.eta_s:
                old = e.hospitals[held.hospital_id]
                if transfer_hold(old, h, case.id):
                    held.status, held.reason = AskStatus.RELEASED, f"Nearer bed found at {h.name}"
                    ask.status = AskStatus.HELD
                    case.log(now, f"{h.name}: yes and nearer · hold moved, {old.name} released")
                    e.publish_hospital(old)
                else:
                    ask.status, ask.reason = AskStatus.NO, "No free bed when we tried to hold it"
            else:
                ask.status, ask.reason = AskStatus.RELEASED, "A nearer bed is already held"
                case.log(now, f"{h.name}: yes · not needed, a nearer bed is held")
        e.publish_hospital(h)
        self._settle(case)

    def _settle(self, case: Case) -> None:
        held = case.held_ask()
        pending = [a for a in case.asks if a.batch == case.bed_batch and a.status is AskStatus.PENDING]
        if held is not None and all(a.eta_s >= held.eta_s for a in pending):
            self._finalize(case, held, pending)
        elif held is None and not pending:
            self.e.cancel(case.bed_timer)
            self._ask_batch(case)

    def _finalize(self, case: Case, held: Ask, pending: list[Ask]) -> None:
        e = self.e
        now = e.clock()
        e.cancel(case.bed_timer)
        case.bed_timer = None
        for a in pending:
            a.status, a.reason = AskStatus.RELEASED, "Bed found elsewhere: no longer needed"
        hid = held.hospital_id
        case.hospital_id = hid
        case.mark("bed_held", now)
        route = e.graph.route_from_tree(case.hosp_tree, case.hosp_nodes[hid], toward_root=False)
        case.route_hospital, case.eta_hospital_s = route.points, route.seconds
        case.log(now, f"Bed confirmed at {held.name} · {mins(route.seconds)} from the scene · others released")
        if case.onboard:
            e.start_hospital_leg(case)

    def window_closed(self, case: Case, batch: int) -> None:
        """Timer: the 2-minute window for one batch is over."""
        if batch != case.bed_batch or case.hospital_id:
            return
        e = self.e
        now = e.clock()
        for a in case.asks:
            if a.batch == batch and a.status is AskStatus.PENDING:
                a.status, a.answered_at = AskStatus.EXPIRED, now
                e.hospitals[a.hospital_id].note_reply("expired", None)
                case.log(now, f"{a.name} did not reply in time · reported")
                e.report("hospital", a.hospital_id, case.id, "no reply in time")
                e.publish_hospital(e.hospitals[a.hospital_id])
        case.bed_timer = None
        held = case.held_ask()
        if held is not None:
            self._finalize(case, held, [])
        else:
            self._ask_batch(case)

    def rebook(self, case: Case) -> None:
        """The crew asked for another hospital."""
        e = self.e
        now = e.clock()
        old = case.hospital_id
        exclude: set[str] = set()
        if old is not None:
            exclude.add(old)
            e.hospitals[old].release(case.id)
            for a in case.asks:
                if a.hospital_id == old and a.status is AskStatus.HELD:
                    a.status, a.reason = AskStatus.RELEASED, "Crew asked for another hospital"
            case.hospital_id, case.route_hospital, case.eta_hospital_s = None, (), None
            e.publish_hospital(e.hospitals[old])
        else:
            for a in case.asks:
                if a.status in (AskStatus.PENDING, AskStatus.HELD):
                    if a.status is AskStatus.HELD:
                        e.hospitals[a.hospital_id].release(case.id)
                    a.status, a.reason = AskStatus.RELEASED, "Asking again"
        e.cancel(case.bed_timer)
        case.bed_timer = None
        origin = None
        if case.onboard and case.ambulance_id:
            origin = e.graph.snap(e.fleet[case.ambulance_id].pos)
        case.log(now, "Asking hospitals again")
        self.start(case, origin=origin, exclude=frozenset(exclude))

    def escalate(self, case: Case) -> None:
        """A bystander tapped "Getting worse"."""
        e = self.e
        now = e.clock()
        if case.severity is Severity.CRITICAL:
            case.log(now, "Bystander: getting worse")
            return
        case.severity = Severity.CRITICAL
        case.needs |= Cap.TRAUMA_TEAM | Cap.ICU | Cap.CT
        case.log(now, "Bystander: getting worse · now critical")
        if case.hospital_id is None or not e.hospitals[case.hospital_id].can_treat(case.needs):
            self.rebook(case)
