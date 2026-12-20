"""The simulator: simulated cases play every role, live test cases wait for the team."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from dataclasses import replace
from typing import Any

import pytest

from goldenhour.engine import Engine
from goldenhour.engine.geo import haversine_m

from .conftest import FAST, wait_for

SIM = replace(
    FAST,
    sim_enabled=True,
    sim_tick_s=0.05,
    sim_speed=200.0,  # vehicles and helpers move 200 times faster than real life
    sim_scene_s=20.0,  # 0.1 s at that speed
    sim_reply_scale=0.02,  # simulated people answer in a fraction of a second
    ambulance_accept_timeout_s=3.0,
    hospital_reply_timeout_s=3.0,
)


@pytest.fixture
def sim_engine(world_factory: Callable[[], Any]) -> Iterator[Engine]:
    e = Engine(SIM, world_factory())
    e.start()
    yield e
    e.stop()


def case(e: Engine, cid: str) -> dict[str, Any]:
    return e.get_case(cid)


def test_simulated_case_runs_to_the_hospital_by_itself(sim_engine: Engine) -> None:
    e = sim_engine
    assert e.sim is not None
    c = e.sim.random_crash()
    assert c["sim"] is True
    assert c["source"] in ("report", "detector", "camera")
    done = wait_for(lambda: case(e, c["id"])["status"] == "closed" and case(e, c["id"]), timeout=20)
    for m in ("ambulance_accepted", "bed_held", "at_scene", "patient_on_board", "at_hospital"):
        assert m in done["milestones"], m
    # the team's ambulance and hospital desk are played by the simulator on a simulated case
    assert done["ambulance_id"] is not None and done["hospital_id"] is not None


def test_live_test_case_waits_for_the_team(sim_engine: Engine) -> None:
    e = sim_engine
    c = e.live_test_case()
    assert c["sim"] is False
    assert c["source"] == "live_test"
    assert c["offers"][0]["ambulance_id"] == "AMB-12"
    asked = {a["hospital_id"] for a in c["asks"]}
    assert "H-MCH" in asked

    time.sleep(1.0)  # simulated people would have answered long ago
    now = case(e, c["id"])
    assert now["offers"][0]["status"] == "pending", "nobody may answer for the team's ambulance"
    mch = next(a for a in now["asks"] if a["hospital_id"] == "H-MCH")
    assert mch["status"] in ("pending", "released"), "nobody may answer for the team's hospital desk"

    after = e.ambulance_reply("AMB-12", c["id"], True)
    assert after["ambulance_id"] == "AMB-12"


def test_simulated_helpers_go_and_reach_the_scene(sim_engine: Engine) -> None:
    e = sim_engine
    # a crash on the road right next to a simulated phone, so someone is close by road
    phones = [d for d in e.devices.values() if d.id.startswith("sim-phone-")]
    phone = min(phones, key=lambda d: haversine_m(d.pos, e.graph.pts[e.graph.snap(d.pos)]))
    lat, lon = e.graph.pts[e.graph.snap(phone.pos)]
    c = e.report_crash(lat, lon, source="report", sim=True)
    assert c["sim"] is True and c["alerted"] > 0
    helpers = wait_for(lambda: case(e, c["id"])["helpers"], timeout=5)
    h = helpers[0]
    assert h["sim"] is True and h["arrive_at"] > h["at"]
    assert len(h["route"]) >= 2
    arrived = wait_for(lambda: [x for x in case(e, c["id"])["helpers"] if x["arrived"]], timeout=10)
    assert arrived[0]["pos"] == arrived[0]["route"][-1]
    assert "helper_at_scene" in case(e, c["id"])["milestones"]
    final = case(e, c["id"])["helpers"]
    # far fewer routes than phones alerted, and nobody sent on a long detour
    assert len(final) <= min(3, c["alerted"])
    assert all(x["meters"] <= 3000 for x in final)


def test_a_real_person_going_is_not_tracked(sim_engine: Engine) -> None:
    e = sim_engine
    c = e.live_test_case()
    lat, lon = c["pos"]
    h = e.helper_going(c["id"], "my-phone-01", lat + 0.004, lon + 0.004)
    assert h["sim"] is False and h["arrive_at"] is None and h["arrived"] is False


def test_autopilot_makes_crashes_but_never_too_many(sim_engine: Engine) -> None:
    e = sim_engine
    assert e.sim is not None
    view = e.set_autopilot(on=True, every_s=0.2, speed=8)
    assert view["on"] is True and view["speed"] == 8
    wait_for(lambda: e.sim is not None and e.sim.autopilot.made >= 1, timeout=5)
    peak = 0
    end = time.monotonic() + 2.0
    while time.monotonic() < end:
        peak = max(peak, e.open_cases())
        time.sleep(0.02)
    assert peak <= e.sim.autopilot.max_open
    off = e.set_autopilot(on=False)
    assert off["on"] is False and off["next_at"] is None
    made = e.sim.autopilot.made
    time.sleep(0.5)
    assert e.sim.autopilot.made == made


def test_snapshot_has_autopilot_and_phones(sim_engine: Engine) -> None:
    snap = sim_engine.snapshot()
    assert snap["autopilot"]["on"] is False
    assert snap["manual"] == {"ambulance": "AMB-12", "hospital": "H-MCH"}
    assert len(snap["sim_phones"]) == 160


# ---- GPS from the phone in the ambulance (test drive) ----------------------------------


def test_gps_far_from_the_highway_is_refused(sim_engine: Engine) -> None:
    from goldenhour.engine.errors import Conflict

    e = sim_engine
    with pytest.raises(Conflict, match="km from the demo highway"):
        e.ambulance_location("AMB-12", 24.9, 84.18)  # a town about 800 km away
    assert e.fleet["AMB-12"].gps_live is False


def test_gps_off_hands_the_ambulance_back_to_the_simulator(sim_engine: Engine) -> None:
    e = sim_engine
    amb = e.fleet["AMB-07"]
    lat, lon = e.graph.pts[e.graph.node_at_km(amb.km + 2, "N")]  # on the road, 2 km on
    view = e.ambulance_location("AMB-07", lat, lon)
    assert view["gps_live"] is True
    view = e.ambulance_gps_off("AMB-07")
    assert view["gps_live"] is False
    # it is away from base and free, so the simulator drives it home
    wait_for(lambda: haversine_m(e.fleet["AMB-07"].pos, amb.base) < 50, timeout=5)


def test_gps_ends_by_itself_when_the_phone_goes_quiet(sim_engine: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    import goldenhour.engine.engine as engine_mod

    monkeypatch.setattr(engine_mod, "GPS_STALE_S", 0.3)
    e = sim_engine
    lat, lon = e.graph.pts[e.graph.node_at_km(e.fleet["AMB-12"].km, "N")]
    e.ambulance_location("AMB-12", lat, lon)
    assert e.fleet["AMB-12"].gps_live is True
    wait_for(lambda: not e.fleet["AMB-12"].gps_live, timeout=3)


def test_real_case_gets_the_team_units_answered_after_a_grace(sim_engine: Engine) -> None:
    """A phone report or camera case on the public demo, with nobody at the team's phones:
    the simulator answers for AMB-12 and the hospital desk, but only after TEAM_GRACE_S."""
    e = sim_engine
    km, side = e._live_test_spot()  # the spot where AMB-12 is the fastest unit
    lat, lon = e.graph.pts[e.graph.node_at_km(km, side)]
    c = e.report_crash(lat, lon, direction=side, source="report")
    assert c["sim"] is False and c["offers"][0]["ambulance_id"] == "AMB-12"
    done = wait_for(lambda: (x := case(e, c["id"]))["ambulance_id"] and x, timeout=5)
    assert done["ambulance_id"] == "AMB-12", "stood in for the team's driver, not passed on"
    assert done["offers"][0]["status"] == "accepted"


def test_autopilot_ignores_real_cases(sim_engine: Engine) -> None:
    e = sim_engine
    for km in (330.0, 345.0, 360.0):
        e.live_test_case(km, "N")  # three real cases nobody answers
    assert e.open_cases() >= 3 and e.open_cases(sim_only=True) == 0
    e.set_autopilot(on=True, every_s=10)
    made = wait_for(lambda: e.sim is not None and e.sim.autopilot.made, timeout=5)
    assert made >= 1
