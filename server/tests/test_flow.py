"""The response workflow end to end, on real threads and timers."""

from __future__ import annotations

import pytest

from goldenhour.engine import Conflict
from goldenhour.engine.graph import AMBULANCE

from .conftest import crash_at, wait_for


def test_fastest_ambulance_is_offered_first(engine) -> None:
    view = crash_at(engine)
    first = view["offers"][0]
    g = engine.graph
    times = {
        aid: g.astar(g.snap(a.pos), g.node_at_km(342, "N"), AMBULANCE).seconds  # type: ignore[union-attr]
        for aid, a in engine.fleet.items()
    }
    assert first["ambulance_id"] == min(times, key=times.get)
    assert engine.fleet[first["ambulance_id"]].status.value == "offered"


def test_no_answer_passes_the_job_on(engine) -> None:
    view = crash_at(engine)
    cid = view["id"]
    c = wait_for(lambda: (c := engine.get_case(cid)) and len(c["offers"]) >= 2 and c)
    assert c["offers"][0]["status"] == "expired"
    assert c["offers"][1]["eta_s"] >= c["offers"][0]["eta_s"]
    assert engine.fleet[c["offers"][0]["ambulance_id"]].status.value == "available"
    assert any(r["reason"] == "no answer in time" for r in engine.snapshot()["reports"])


def test_decline_passes_on_and_accept_assigns(engine) -> None:
    cid = crash_at(engine)["id"]
    first = engine.get_case(cid)["offers"][0]["ambulance_id"]
    engine.ambulance_reply(first, cid, False, "Vehicle issue")
    c = engine.get_case(cid)
    assert c["offers"][0]["status"] == "declined" and c["offers"][0]["reason"] == "Vehicle issue"
    second = c["offers"][1]["ambulance_id"]
    c = engine.ambulance_reply(second, cid, True)
    assert c["ambulance_id"] == second and c["status"] == "en_route"
    assert engine.fleet[second].status.value == "to_scene"
    with pytest.raises(Conflict):  # the job is taken
        engine.ambulance_reply(first, cid, True)


def test_two_crashes_never_get_the_same_ambulance(engine) -> None:
    a = crash_at(engine, 342.0)
    b = crash_at(engine, 342.5)
    assert a["offers"][0]["ambulance_id"] != b["offers"][0]["ambulance_id"]


def _beds_everywhere(engine) -> None:
    for h in engine.hospitals.values():  # the demo world has a full trauma centre
        h.set_beds(5, 10)


def test_only_the_nearest_suitable_hospital_is_asked_first(engine) -> None:
    _beds_everywhere(engine)
    c = crash_at(engine)  # serious with heavy bleeding: several hospitals qualify
    assert len(c["asks"]) == 1
    first = c["asks"][0]
    assert first["seq"] == 1 and first["status"] == "pending"
    assert first["deadline"] - first["sent_at"] == pytest.approx(engine.cfg.hospital_reply_timeout_s)
    g = engine.graph
    needs = engine.cases[c["id"]].needs
    able = [h for h in engine.hospitals.values() if h.can_treat(needs)]
    times = g.shortest_tree(engine.cases[c["id"]].node, AMBULANCE, targets={engine.hosp_nodes[h.id] for h in able})[0]
    nearest = min(able, key=lambda h: times.get(engine.hosp_nodes[h.id], float("inf")))
    assert first["hospital_id"] == nearest.id


def test_a_no_with_a_reason_asks_the_next_nearest_at_once(engine) -> None:
    _beds_everywhere(engine)
    cid = crash_at(engine)["id"]
    first = engine.get_case(cid)["asks"][0]["hospital_id"]
    c = engine.hospital_reply(first, cid, False, "Other: lift out of order")
    a, b = c["asks"]
    assert a["status"] == "no" and a["reason"] == "Other: lift out of order"
    assert b["status"] == "pending" and b["seq"] == 2 and b["hospital_id"] != first
    assert b["eta_s"] >= a["eta_s"]
    assert engine.hospitals[first].view()["record"]["reasons"] == {"Other": 1}
    assert any(r["who"] == first and r["reason"] == "Other: lift out of order" for r in engine.snapshot()["reports"])
    with pytest.raises(Conflict):  # its request is closed
        engine.hospital_reply(first, cid, True)


def test_no_reply_in_time_asks_the_next_nearest(engine) -> None:
    cid = crash_at(engine)["id"]
    c = wait_for(lambda: (c := engine.get_case(cid)) and len(c["asks"]) >= 2 and c)
    assert c["asks"][0]["status"] == "expired"
    assert c["asks"][1]["status"] == "pending" and c["asks"][1]["seq"] == 2
    assert engine.hospitals[c["asks"][0]["hospital_id"]].expired >= 1


def test_first_yes_holds_the_bed_and_ends_the_search(engine) -> None:
    _beds_everywhere(engine)
    cid = crash_at(engine)["id"]
    first = engine.get_case(cid)["asks"][0]["hospital_id"]
    engine.hospital_reply(first, cid, False, "No ICU bed")
    second = engine.get_case(cid)["asks"][1]["hospital_id"]
    free = engine.hospitals[second].beds_free
    c = engine.hospital_reply(second, cid, True)
    assert c["hospital_id"] == second
    assert [a["status"] for a in c["asks"]] == ["no", "held"]
    assert engine.hospitals[second].beds_free == free - 1
    assert c["route_hospital"] and c["eta_hospital_s"] > 0
    assert engine.cases[cid].pending_ask() is None


def test_asking_again_skips_hospitals_that_said_no(engine) -> None:
    _beds_everywhere(engine)
    cid = crash_at(engine)["id"]
    first = engine.get_case(cid)["asks"][0]["hospital_id"]
    engine.hospital_reply(first, cid, False, "CT not working")
    second = engine.get_case(cid)["asks"][1]["hospital_id"]
    engine.hospital_reply(second, cid, True)
    c = engine.rebook(cid)  # the crew wants another hospital
    asks = c["asks"]
    assert asks[1]["status"] == "released" and c["hospital_id"] is None
    assert asks[-1]["status"] == "pending" and asks[-1]["hospital_id"] not in {first, second}


def test_nearest_clinic_that_cannot_treat_is_skipped(engine) -> None:
    c = crash_at(engine, awake=True, breathing=False)
    assert c["severity"] == "critical"
    assert c["skipped"] and "icu" in c["skipped"]["missing"]
    assert c["skipped"]["id"] not in {a["hospital_id"] for a in c["asks"]}


def test_route_only_for_people_who_say_they_are_going(engine) -> None:
    c = crash_at(engine)
    assert c["helpers"] == [] and engine.routes.stats()["size"] == 0
    lat, lon = engine.graph.pts[engine.graph.node_at_km(341.2, "N")]
    h = engine.helper_going(c["id"], "phone-abc-123", lat, lon)
    assert h["meters"] > 500 and h["route"][-1] == c["pos"]
    assert h["id"].startswith("helper-") and "phone-abc" not in h["id"]
    again = engine.helper_going(c["id"], "phone-xyz-789", lat, lon)
    assert again["meters"] == h["meters"]
    assert engine.routes.stats()["hits"] >= 1  # second helper served from the LRU cache
    assert len(engine.get_case(c["id"])["helpers"]) == 2


def test_full_trip_closes_the_case(engine) -> None:
    cid = crash_at(engine)["id"]
    amb = engine.get_case(cid)["offers"][0]["ambulance_id"]
    engine.ambulance_reply(amb, cid, True)
    near = engine.get_case(cid)["asks"][0]["hospital_id"]
    engine.hospital_reply(near, cid, True)
    engine.arrived_by_hand(cid)
    c = engine.onboard(cid)
    assert c["status"] == "to_hospital"
    c = engine.arrived_by_hand(cid)
    assert c["status"] == "closed"
    assert set(c["milestones"]) >= {"ambulance_accepted", "bed_held", "at_scene", "patient_on_board", "at_hospital"}
    assert engine.fleet[amb].status.value == "available"


def test_closed_road_reroutes_an_ambulance_already_driving(engine) -> None:
    cid = crash_at(engine, 352.0, "N")["id"]
    amb = engine.get_case(cid)["offers"][0]["ambulance_id"]
    engine.ambulance_reply(amb, cid, True)
    g = engine.graph
    route = [engine._node_at[p] for p in engine.cases[cid].route_scene if p in engine._node_at]
    stretch = [n for n in route if g.cw[n] in ("N", "S") and g.km[n] is not None]
    side = g.cw[stretch[len(stretch) // 2]]
    kms = sorted(g.km[n] for n in stretch if g.cw[n] == side)
    mid = kms[len(kms) // 2]
    engine.add_roadworks(side, mid - 0.5, mid + 0.5, "closed", 30)
    c = wait_for(lambda: (c := engine.get_case(cid)) and c["rerouted"] and c)
    assert c["rerouted"]["ambulance_id"] == amb and c["rerouted"]["leg"] == "scene"
    assert any("re-routed" in t["text"] for t in c["timeline"])


def _close_a_case(engine) -> str:
    cid = crash_at(engine)["id"]
    amb = engine.get_case(cid)["offers"][0]["ambulance_id"]
    engine.ambulance_reply(amb, cid, True)
    engine.hospital_reply(engine.get_case(cid)["asks"][0]["hospital_id"], cid, True)
    engine.arrived_by_hand(cid)
    engine.onboard(cid)
    assert engine.arrived_by_hand(cid)["status"] == "closed"
    return cid


def test_a_closed_case_stays_closed(engine) -> None:
    cid = _close_a_case(engine)
    beds = {hid: h.beds_free for hid, h in engine.hospitals.items()}
    for step in (engine.rebook, engine.worse, engine.onboard, engine.arrived_by_hand):
        with pytest.raises(Conflict):
            step(cid)
    c = engine.get_case(cid)
    assert c["status"] == "closed" and engine.open_cases() == 0
    assert {hid: h.beds_free for hid, h in engine.hospitals.items()} == beds, "no bed held for a closed case"


def test_another_hospital_while_driving_waits_for_the_next_yes(engine) -> None:
    _beds_everywhere(engine)
    cid = crash_at(engine)["id"]
    engine.ambulance_reply(engine.get_case(cid)["offers"][0]["ambulance_id"], cid, True)
    first = engine.get_case(cid)["asks"][0]["hospital_id"]
    engine.hospital_reply(first, cid, True)
    engine.arrived_by_hand(cid)
    assert engine.onboard(cid)["status"] == "to_hospital"
    c = engine.rebook(cid)  # the crew asks for another hospital on the way
    assert c["status"] == "on_scene" and c["hospital_id"] is None
    engine.arrived_by_hand(cid)  # pressing "arrived" now must not fail (it used to raise KeyError)
    nxt = engine.get_case(cid)["asks"][-1]["hospital_id"]
    c = engine.hospital_reply(nxt, cid, True)
    assert c["status"] == "to_hospital" and c["hospital_id"] == nxt
    assert engine.arrived_by_hand(cid)["status"] == "closed"


def test_when_every_hospital_says_no_the_search_starts_again(engine) -> None:
    _beds_everywhere(engine)
    cid = crash_at(engine)["id"]
    for _ in range(20):
        c = engine.get_case(cid)
        pending = [a for a in c["asks"] if a["status"] == "pending"]
        if not pending:
            break
        engine.hospital_reply(pending[0]["hospital_id"], cid, False, "No ICU bed")
    asked = len(engine.get_case(cid)["asks"])
    assert engine.cases[cid].pending_ask() is None
    # FAST retries after no_ambulance_retry_s (5 s): the same hospitals are asked again
    c = wait_for(lambda: (c := engine.get_case(cid)) and len(c["asks"]) > asked and c, timeout=8)
    assert c["asks"][-1]["status"] == "pending"
