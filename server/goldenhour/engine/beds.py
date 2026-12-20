"""Hospital loop, run at the same time as the ambulance loop."""

from __future__ import annotations

import heapq
from typing import TYPE_CHECKING

from .dispatch import mins
from .errors import Conflict
from .graph import AMBULANCE
from .models import Ask, AskStatus, Cap, Case, CaseStatus, Severity

if TYPE_CHECKING:
    from .engine import Engine


class BedBroker:
    """How a bed is found: one hospital at a time, nearest first.

    1. One forward Dijkstra from the crash gives the traffic-aware drive time to every
       nearby hospital.
    2. Keep the 10 nearest (heapq.nsmallest, O(n log 10)), then only those that can treat
       the injury: a capability bitmask, one AND each. They wait in a min-heap by drive
       time, so the next nearest is one pop, O(log n).
    3. Ask the nearest. It has 90 seconds (hospital_reply_timeout_s) on one timer.
         yes      hold the bed under that hospital's lock; done. The ambulance is routed there.
         no       a reason is required; it goes on the hospital's record; ask the next at once.
         silence  the timer marks it "no reply" on the record; ask the next.
    4. Nobody left: the operator is told to phone hospitals, and the search starts again
       every no_ambulance_retry_s (beds free up, a "no" may have been for that moment).

    A case has at most one open request, so there is no second hold to move or release.
    """

    def __init__(self, engine: Engine) -> None:
        self.e = engine

    def start(self, case: Case, *, origin: int | None = None, exclude: frozenset[str] = frozenset()) -> None:
        e = self.e
        cfg = e.cfg
        origin = case.node if origin is None else origin
        near = e.hosp_grid.nearest(case.pos, k=cfg.hospital_candidates * 2, accept=lambda hid: hid not in exclude)
        nodes = {hid: e.hosp_nodes[hid] for _, hid in near}
        dist, _parent = e.graph.shortest_tree(origin, AMBULANCE, targets=set(nodes.values()))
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
        if capable:
            heap = [(eta, eta, hid) for eta, hid in capable]
        else:
            # nobody has everything: closest matches first (most of the needs, then nearest)
            best = sorted(ranked, key=lambda t: (-int(e.hospitals[t[1]].caps & case.needs).bit_count(), t[0]))
            heap = [(float(i), eta, hid) for i, (eta, hid) in enumerate(best)]
            case.log(e.clock(), "No nearby hospital has everything needed · asking the closest matches")
        heapq.heapify(heap)
        case.bed_heap, case.bed_origin = heap, origin
        self._ask_next(case)

    def _ask_next(self, case: Case) -> None:
        e = self.e
        now = e.clock()
        while case.bed_heap:
            _order, eta, hid = heapq.heappop(case.bed_heap)
            if hid not in case.bed_declined:
                break
        else:
            wait = e.cfg.no_ambulance_retry_s
            case.log(now, f"No hospital said yes · operator to phone hospitals · asking again in {round(wait)} s")
            e.report("hospital", None, case.id, "no bed found")
            e.cancel(case.bed_timer)
            case.bed_timer = e.after(wait, case.id, self._retry, case.bed_seq)
            return
        h = e.hospitals[hid]
        timeout = e.cfg.hospital_reply_timeout_s
        case.bed_seq += 1
        h.note_ask()
        case.asks.append(Ask(hid, h.name, eta, case.bed_seq, now, now + timeout))
        case.bed_timer = e.after(timeout, case.id, self.timed_out, case.bed_seq)
        case.log(now, f"Bed request {case.bed_seq} to {h.name} · {mins(eta)} away · {round(timeout)} s to reply")
        e.publish_hospital(h)
        if e.sim:
            e.sim.on_ask(case, h)

    def respond(self, case: Case, hid: str, accept: bool, reason: str | None = None) -> None:
        ask = case.pending_ask(hid)
        if ask is None:
            raise Conflict("This bed request has closed")
        e = self.e
        now = e.clock()
        h = e.hospitals[hid]
        e.cancel(case.bed_timer)
        case.bed_timer = None
        ask.answered_at = now
        reply_s = now - ask.sent_at
        if not accept:
            reason = (reason or "Full: no bed free").strip()
            ask.status, ask.reason = AskStatus.NO, reason
            h.note_reply("no", reply_s, said_full=reason.lower().startswith("full"), reason=reason)
            case.bed_declined.add(hid)
            case.log(now, f"{h.name}: no ({reason}) · reported · asking the next nearest")
            e.report("hospital", hid, case.id, reason)
            e.publish_hospital(h)
            self._ask_next(case)
            return
        h.note_reply("yes", reply_s)
        if not h.try_hold(case.id):  # another case took the last bed a moment earlier
            ask.status, ask.reason = AskStatus.NO, "No free bed when we tried to hold it"
            case.bed_declined.add(hid)
            case.log(now, f"{h.name}: yes, but its last bed was just taken · asking the next nearest")
            e.publish_hospital(h)
            self._ask_next(case)
            return
        ask.status = AskStatus.HELD
        e.publish_hospital(h)
        self._confirm(case, ask)

    def _confirm(self, case: Case, ask: Ask) -> None:
        e = self.e
        now = e.clock()
        hid = ask.hospital_id
        case.hospital_id = hid
        case.mark("bed_held", now)
        origin = case.node if case.bed_origin is None else case.bed_origin
        route = e.cached_route(origin, e.hosp_nodes[hid], AMBULANCE)  # today's traffic and roadworks
        if route is not None:
            case.route_hospital, case.eta_hospital_s = route.points, route.seconds
        when = f" · {mins(route.seconds)} from the scene" if route is not None else ""
        case.log(now, f"{ask.name}: yes · bed held{when}")
        if case.onboard:
            e.start_hospital_leg(case)

    def _retry(self, case: Case, seq: int) -> None:
        """Timer: every hospital said no or stayed silent a while ago. Ask them all again,
        unless something happened meanwhile (a bed found, a new search, the case closed)."""
        if case.closed or case.hospital_id or seq != case.bed_seq or case.pending_ask() is not None:
            return
        e = self.e
        case.bed_timer = None
        case.bed_declined.clear()
        origin = None
        if case.onboard and case.ambulance_id:
            origin = e.graph.snap(e.fleet[case.ambulance_id].pos)
        case.log(e.clock(), "Asking hospitals again")
        self.start(case, origin=origin)

    def timed_out(self, case: Case, seq: int) -> None:
        """Timer: the hospital asked in request `seq` did not answer in time."""
        if seq != case.bed_seq or case.hospital_id:
            return
        ask = case.pending_ask()
        if ask is None:
            return
        e = self.e
        now = e.clock()
        ask.status, ask.answered_at = AskStatus.EXPIRED, now
        h = e.hospitals[ask.hospital_id]
        h.note_reply("expired", None)
        case.bed_declined.add(ask.hospital_id)
        case.bed_timer = None
        case.log(now, f"{ask.name} did not reply in {round(e.cfg.hospital_reply_timeout_s)} s · reported · asking the next nearest")
        e.report("hospital", ask.hospital_id, case.id, "no reply in time")
        e.publish_hospital(h)
        self._ask_next(case)

    def rebook(self, case: Case) -> None:
        """The crew asked for another hospital, or the patient now needs more."""
        if case.closed:
            raise Conflict("This case is closed: the patient has been handed over")
        e = self.e
        now = e.clock()
        old = case.hospital_id
        if old is not None:
            e.hospitals[old].release(case.id)
            case.bed_declined.add(old)
            for a in case.asks:
                if a.hospital_id == old and a.status is AskStatus.HELD:
                    a.status, a.reason = AskStatus.RELEASED, "Crew asked for another hospital"
            case.hospital_id, case.route_hospital, case.eta_hospital_s = None, (), None
            if case.status is CaseStatus.TO_HOSPITAL:
                # no bed to drive to until the next yes, which routes from where it is then
                case.status = CaseStatus.ON_SCENE
            e.publish_hospital(e.hospitals[old])
        elif (open_ask := case.pending_ask()) is not None:
            open_ask.status, open_ask.reason, open_ask.answered_at = AskStatus.RELEASED, "Asking again", now
        e.cancel(case.bed_timer)
        case.bed_timer = None
        origin = None
        if case.onboard and case.ambulance_id:
            origin = e.graph.snap(e.fleet[case.ambulance_id].pos)
        case.log(now, "Asking hospitals again · skipping those that said no")
        self.start(case, origin=origin, exclude=frozenset(case.bed_declined))

    def escalate(self, case: Case) -> None:
        """A bystander tapped "Getting worse"."""
        if case.closed:
            raise Conflict("This case is closed: the patient is at the hospital")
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
