"""Ambulance loop: the fastest free ambulance gets the job, with 60 s to accept, else the next."""

from __future__ import annotations

import heapq
from typing import TYPE_CHECKING

from .errors import Conflict
from .geo import Polyline
from .graph import AMBULANCE
from .models import AmbStatus, Case, CaseStatus, Offer, OfferStatus

if TYPE_CHECKING:
    from .engine import Engine


def mins(seconds: float) -> str:
    return f"{max(1, round(seconds / 60))} min"


class AmbulanceDispatcher:
    """How the next ambulance is picked.

    1. The spatial grid gives the k nearest free ambulances in a straight line: cheap.
    2. One reverse Dijkstra from the crash gives every candidate's real drive time in a
       single pass, instead of one search per ambulance. The same search tree already holds
       each one's route.
    3. Candidates wait in a min-heap by drive time, so "next best" is O(log n).

    All of this runs on the case's shard thread. The only shared state it touches is the
    ambulance's status, changed under that ambulance's own lock (try_offer), so two cases
    can never both win one vehicle.
    """

    def __init__(self, engine: Engine) -> None:
        self.e = engine

    def start(self, case: Case) -> None:
        self._build_queue(case)
        self._offer_next(case)

    def _build_queue(self, case: Case) -> None:
        e = self.e

        def free(aid: str) -> bool:  # read without the lock: try_offer checks again
            return e.fleet[aid].status is AmbStatus.AVAILABLE and aid not in case.amb_tried

        near = e.amb_grid.nearest(case.pos, k=e.cfg.ambulance_candidates, accept=free)
        nodes = {aid: e.graph.snap(e.fleet[aid].pos) for _, aid in near}
        dist, parent = e.graph.shortest_tree(case.node, AMBULANCE, targets=set(nodes.values()), reverse=True)
        case.amb_heap = [(dist[n], aid) for aid, n in nodes.items() if n in dist]
        heapq.heapify(case.amb_heap)
        case.amb_tree, case.amb_nodes = parent, nodes

    def _pop_and_offer(self, case: Case) -> bool:
        e = self.e
        while case.amb_heap:
            eta, aid = heapq.heappop(case.amb_heap)
            if aid in case.amb_tried:
                continue
            case.amb_tried.add(aid)
            amb = e.fleet[aid]
            if not amb.try_offer(case.id):
                continue  # took another job meanwhile
            route = e.graph.route_from_tree(case.amb_tree, case.amb_nodes[aid], toward_root=True)
            now = e.clock()
            timeout = e.cfg.ambulance_accept_timeout_s
            case.offers.append(Offer(aid, eta, route.meters, now, now + timeout, route.points))
            case.offer_timer = e.after(timeout, case.id, self.expire, aid)
            case.log(now, f"Job offered to {aid} · {mins(eta)} away · {round(timeout)} s to accept")
            e.publish_ambulance(amb)
            if e.sim:
                e.sim.on_offer(case, amb)
            return True
        return False

    def _offer_next(self, case: Case) -> None:
        if self._pop_and_offer(case):
            return
        self._build_queue(case)  # someone may have become free since the case opened
        if self._pop_and_offer(case):
            return
        e = self.e
        case.log(e.clock(), f"No ambulance free · operator alerted · trying again in {round(e.cfg.no_ambulance_retry_s)} s")
        e.report("ambulance", None, case.id, "no ambulance free")
        e.after(e.cfg.no_ambulance_retry_s, case.id, self._retry)

    def _retry(self, case: Case) -> None:
        if case.ambulance_id or case.closed or case.pending_offer():
            return
        case.amb_tried.clear()
        self._offer_next(case)

    def respond(self, case: Case, aid: str, accept: bool, reason: str | None = None) -> None:
        offer = case.pending_offer()
        if offer is None or offer.ambulance_id != aid:
            raise Conflict("This job is no longer waiting for your answer")
        e = self.e
        now = e.clock()
        amb = e.fleet[aid]
        e.cancel(case.offer_timer)
        case.offer_timer = None
        offer.answered_at = now
        if accept:
            if not amb.accept(case.id):
                raise Conflict("This ambulance is not holding the offer")
            offer.status = OfferStatus.ACCEPTED
            case.ambulance_id = aid
            case.status = CaseStatus.EN_ROUTE
            case.mark("ambulance_accepted", now)
            # route again from where it is now: it may have moved (driving home) during the
            # offer, and a road may have closed since the offer's route was made
            points, eta = offer.route, offer.eta_s
            try:
                fresh = e.cached_route(e.graph.snap(amb.pos), case.node, AMBULANCE)
            except ValueError:
                fresh = None
            if fresh is not None:
                points, eta = (amb.pos, *fresh.points), fresh.seconds
            case.route_scene, case.eta_scene_s = points, eta
            amb.start_leg(case.id, AmbStatus.TO_SCENE, Polyline(points), "scene", eta)
            case.log(now, f"{aid} accepted · {mins(eta)} to the scene")
        else:
            amb.withdraw(case.id)
            offer.status = OfferStatus.DECLINED
            offer.reason = reason or "No reason given"
            case.log(now, f"{aid} declined ({offer.reason}) · reported · passing on")
            e.report("ambulance", aid, case.id, offer.reason)
            self._offer_next(case)
        e.publish_ambulance(amb)

    def expire(self, case: Case, aid: str) -> None:
        """Timer: the ambulance did not answer in time. Runs on the same shard as respond(),
        so a reply and a timeout can never both win; whichever is first in the queue does."""
        offer = case.pending_offer()
        if offer is None or offer.ambulance_id != aid:
            return
        e = self.e
        now = e.clock()
        offer.status, offer.answered_at = OfferStatus.EXPIRED, now
        case.offer_timer = None
        amb = e.fleet[aid]
        amb.withdraw(case.id)
        case.log(now, f"{aid} did not answer in {round(e.cfg.ambulance_accept_timeout_s)} s · reported · passing on")
        e.report("ambulance", aid, case.id, "no answer in time")
        self._offer_next(case)
        e.publish_ambulance(amb)
