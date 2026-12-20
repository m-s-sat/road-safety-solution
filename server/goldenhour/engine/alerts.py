"""One-way alert to people near the crash, and routes for those who choose to go."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .errors import Conflict
from .geo import haversine_m
from .graph import PUBLIC, Route
from .models import Case, Helper, anon_id

MAX_REAL_HELPERS = 20  # real people going to one crash; more are thanked and turned away

if TYPE_CHECKING:
    from .engine import Engine


class NearbyAlerter:
    """Nobody is asked to reply.

    * Phones with the app open get every new case on the live feed and check the distance
      themselves, so the server never learns who is nearby.
    * Registered SMS phones (team test phones only) are found with one grid query,
      O(cells + hits), and texted from the I/O pool so the shard never waits on the network.
    * A route costs a graph search, so one is made only for a person who taps "I'm going".
      Helpers near one crash snap to the same road nodes, so the LRU cache answers most of
      them without a search.
    """

    def __init__(self, engine: Engine) -> None:
        self.e = engine

    def alert(self, case: Case) -> None:
        e = self.e
        hits = e.device_grid.within(case.pos, e.cfg.alert_radius_m)
        case.alerted = len(hits)
        if e.sim:
            e.sim.on_alert(case, [did for _, did in hits])
        phones = [p for _, did in hits if (d := e.devices.get(did)) and (p := d.phone)]
        if phones:
            e.io.submit(e.sms.send, phones, self.sms_text(case))
        case.log(
            e.clock(),
            f"One-way alert to {len(hits)} phone(s) within {e.cfg.alert_radius_m / 1000:g} km · no reply needed",
        )

    def sms_text(self, case: Case) -> str:
        where = f"NH16 km {case.km:.1f}" if case.km is not None else "the highway"
        return (
            f"ROAD CRASH near you: {where}. Severity: {case.severity.value}. "
            f"If you can help safely: hazard lights on, stay off the road. "
            f"First-aid steps: {self.e.cfg.public_app_url}/alert?case={case.id} . No need to reply."
        )

    def going(self, case: Case, device_id: str, pos: tuple[float, float], sim: bool = False) -> dict[str, Any]:
        if case.closed:
            raise Conflict("This case is closed")
        e = self.e
        route = self.route_for(pos, case)
        if route is None:
            raise Conflict("No road route from where you are")
        # draw from where the person is, then along the road; distance and time are by road
        points = route.points if haversine_m(pos, route.points[0]) < 5 else [pos, *route.points]
        now = e.clock()
        helper = Helper(anon_id(device_id), pos, points, route.meters, route.seconds, now, sim=sim)
        first = helper.id not in case.helpers
        if first and not sim and sum(not h.sim for h in case.helpers.values()) >= MAX_REAL_HELPERS:
            raise Conflict("Enough people are already going to help. Thank you: please stay safe.")
        case.helpers[helper.id] = helper
        if sim and e.sim:
            # a simulated person moves along the route; the phone screens draw the movement
            # from arrive_at, so the server sends nothing while they travel
            travel = max(route.seconds / e.sim.speed, 3.0)
            helper.arrive_at = now + travel
            e.after(travel, case.id, self.reached, helper.id)
        if first:
            who = "A simulated person nearby" if sim else "Someone nearby"
            case.log(now, f"{who} is going to help · {round(route.meters)} m by road")
        return helper.view(full=True)

    def route_for(self, pos: tuple[float, float], case: Case) -> Route | None:
        """Fastest road route for someone near the highway. They can join either carriageway
        by a local road, so both are tried and the faster kept: 2 cached A* searches."""
        e = self.e
        starts = {e.graph.snap(pos, carriageway=cw) for cw in ("N", "S")}
        routes = [r for s in starts if (r := e.cached_route(s, case.node, PUBLIC)) is not None]
        return min(routes, key=lambda r: r.seconds) if routes else None

    def reached(self, case: Case, helper_id: str) -> None:
        h = case.helpers.get(helper_id)
        if h is None or h.arrived or case.closed:
            return
        now = self.e.clock()
        h.arrived, h.pos = True, h.route[-1]
        case.mark("helper_at_scene", now)
        case.log(now, "A simulated helper reached the scene · keeps the area safe and follows the first-aid card")
