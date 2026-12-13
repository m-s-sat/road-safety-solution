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


def test_hospital_loop_holds_the_nearest_yes(engine) -> None:
    for h in engine.hospitals.values():  # the demo world has a full trauma centre
        h.set_beds(5, 10)
    cid = crash_at(engine)["id"]  # serious with heavy bleeding: several hospitals qualify
    asks = engine.get_case(cid)["asks"]
    assert len(asks) == 3 and asks[0]["eta_s"] <= asks[1]["eta_s"] <= asks[2]["eta_s"]
    near, mid, far = (a["hospital_id"] for a in asks)
    free_before = {h: engine.hospitals[h].beds_free for h in (near, far)}

    c = engine.hospital_reply(far, cid, True)  # farthest says yes first: held for now
    assert c["hospital_id"] is None
    assert engine.hospitals[far].beds_free == free_before[far] - 1

    c = engine.hospital_reply(near, cid, True)  # nearest says yes: hold moves, done
    assert c["hospital_id"] == near
    status = {a["hospital_id"]: a["status"] for a in c["asks"]}
    assert status == {near: "held", mid: "released", far: "released"}
    assert engine.hospitals[far].beds_free == free_before[far]
    assert engine.hospitals[near].beds_free == free_before[near] - 1
    assert c["route_hospital"] and c["eta_hospital_s"] > 0


def test_silent_batch_moves_to_the_next_three(engine) -> None:
    cid = crash_at(engine)["id"]
    c = wait_for(lambda: (c := engine.get_case(cid)) and any(a["batch"] == 2 for a in c["asks"]) and c)
    assert all(a["status"] == "expired" for a in c["asks"] if a["batch"] == 1)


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
