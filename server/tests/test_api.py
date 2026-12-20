from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from goldenhour.api.app import create_app
from goldenhour.api.settings import Settings
from goldenhour.engine import Engine, build_demo_world
from goldenhour.engine.notify import SmsGateway, never_text

from .conftest import FAST


TEAM_PHONE = "+919000000001"  # a made-up number standing in for a team phone


def make_client() -> TestClient:
    settings = Settings(_env_file=None, sms_webhook_token="t0k", sim_enabled=False)
    engine = Engine(FAST, build_demo_world(seed=7), sms=SmsGateway(allowlist=[TEAM_PHONE]))
    return TestClient(create_app(settings, engine=engine))


def test_health_state_and_report() -> None:
    with make_client() as c:
        assert c.get("/health").json()["ok"] is True
        state = c.get("/api/state").json()
        assert len(state["ambulances"]) == 6 and len(state["hospitals"]) == 8
        lat, lon = state["road"]["N"][100]
        r = c.post("/api/cases", json={"lat": lat, "lon": lon, "direction": "N", "answers": {"breathing": False}})
        assert r.status_code == 201
        case = r.json()
        assert case["severity"] == "critical" and case["offers"]
        assert c.get(f"/api/cases/{case['id']}").json()["id"] == case["id"]
        assert c.get("/api/cases/C-9999").status_code == 404


def test_decline_needs_a_reason_and_late_replies_conflict() -> None:
    with make_client() as c:
        lat, lon = c.get("/api/state").json()["road"]["N"][100]
        case = c.post("/api/cases", json={"lat": lat, "lon": lon, "direction": "N"}).json()
        aid = case["offers"][0]["ambulance_id"]
        r = c.post(f"/api/ambulances/{aid}/respond", json={"case_id": case["id"], "accept": False})
        assert r.status_code == 422
        r = c.post(f"/api/ambulances/{aid}/respond", json={"case_id": case["id"], "accept": True})
        assert r.status_code == 200
        r = c.post(f"/api/ambulances/{aid}/respond", json={"case_id": case["id"], "accept": True})
        assert r.status_code == 409


def test_first_aid_cards_are_marked_draft_until_checked() -> None:
    with make_client() as c:
        card = c.get("/api/first-aid", params={"severity": "critical", "lang": "te"}).json()
        assert card["draft"] is True and card["fallback"] is True and len(card["steps"]) == 4


def test_sms_webhook_needs_token_and_parses_km() -> None:
    def sms(c: TestClient, text: str, sender: str = TEAM_PHONE) -> dict:
        return c.post("/api/sms/inbound?token=t0k", json={"payload": {"message": text, "phoneNumber": sender}}).json()

    with make_client() as c:
        assert c.post("/api/sms/inbound", json={"message": "CRASH 342 N"}).status_code == 403
        assert c.post("/api/sms/inbound?token=bad", json={"message": "CRASH 342 N"}).status_code == 403
        assert sms(c, "crash km 342 s")["ok"] is True
        assert sms(c, "CRASH 16.59480,80.89882 N")["ok"] is True
        south = sms(c, "CRASH 342 South, two cars")
        assert south["ok"] is True and c.get(f"/api/cases/{south['case_id']}").json()["direction"] == "S"
        assert sms(c, "hello")["ok"] is False
        assert sms(c, "CRASH 342")["ok"] is False, "a km stone needs a direction"
        assert sms(c, "no crash at 342 S")["ok"] is False
        assert sms(c, "CRASH 342 N", sender="+919999999999")["ok"] is False, "only the team's phones"
        bad = c.post("/api/sms/inbound?token=t0k", json={"payload": "CRASH 342 N"})
        assert bad.status_code == 200 and bad.json()["ok"] is False


def test_sms_never_goes_to_emergency_numbers() -> None:
    for n in ("112", "108", "1033", "+91 112", "100"):
        assert never_text(n), n
    assert not never_text(TEAM_PHONE)
    gw = SmsGateway(allowlist=["112", "108", TEAM_PHONE])
    assert gw.send(["112", "108"], "test") == []


def test_resent_report_opens_one_case_and_device_ids_are_checked() -> None:
    with make_client() as c:
        lat, lon = c.get("/api/state").json()["road"]["N"][100]
        body = {"lat": lat, "lon": lon, "direction": "N", "client_id": "phone-report-0001"}
        first = c.post("/api/cases", json=body).json()
        again = c.post("/api/cases", json=body).json()
        assert first["id"] == again["id"]
        assert c.post("/api/cases", json={**body, "client_id": "x"}).status_code == 422
        sim_id = {"device_id": "sim-phone-001", "lat": lat, "lon": lon}
        assert c.post("/api/devices", json=sim_id).status_code == 409
        long_note = {"notes": ["x" * 5000]}
        assert c.post(f"/api/cases/{first['id']}/notes", json=long_note).status_code == 422


def test_websocket_sends_snapshot_then_updates() -> None:
    with make_client() as c, c.websocket_connect("/ws") as ws:
        first = ws.receive_json()
        assert first["kind"] == "snapshot" and first["data"]["ambulances"]
        lat, lon = first["data"]["road"]["N"][120]
        c.post("/api/cases", json={"lat": lat, "lon": lon, "direction": "N"})
        kinds = []
        while "case" not in kinds and len(kinds) < 20:
            kinds.append(ws.receive_json()["kind"])
        assert "case" in kinds and "ambulance" in kinds  # offer goes out with the case


def test_camera_crash_opens_a_case_at_the_camera() -> None:
    with make_client() as c:
        cams = c.get("/api/state").json()["cameras"]
        assert [x["id"] for x in cams] == ["CAM-1", "CAM-2", "CAM-3"]
        cam = cams[1]
        r = c.post(f"/api/cameras/{cam['id']}/crash", json={"score": 0.82})
        assert r.status_code == 201
        case = r.json()
        assert case["source"] == "camera" and case["direction"] == cam["side"]
        assert abs(case["km"] - cam["km"]) < 0.3
        assert case["severity"] == "critical"  # nobody answered the questions yet
        assert any("CAM-2" in e["text"] for e in case["timeline"])
        assert c.post("/api/cameras/CAM-9/crash", json={}).status_code == 404
        assert c.post(f"/api/cameras/{cam['id']}/crash", json={"score": 3}).status_code == 422


def test_live_test_and_autopilot_endpoints() -> None:
    with make_client() as client:
        r = client.post("/api/live-test", json={})
        assert r.status_code == 201
        body = r.json()
        assert body["source"] == "live_test" and body["sim"] is False
        assert client.post("/api/live-test", json={"km": 340, "direction": "X"}).status_code == 422
        # simulation is off in these tests, so the autopilot cannot start
        assert client.post("/api/sim/autopilot", json={"on": True}).status_code == 409
        assert client.post("/api/sim/autopilot", json={"speed": 50}).status_code == 422


def test_gps_sharing_endpoints() -> None:
    with make_client() as client:
        far = client.post("/api/ambulances/AMB-12/location", json={"lat": 24.9, "lon": 84.18})
        assert far.status_code == 409 and "demo highway" in far.json()["detail"]
        off = client.delete("/api/ambulances/AMB-12/location")
        assert off.status_code == 200 and off.json()["gps_live"] is False
        assert client.delete("/api/ambulances/AMB-99/location").status_code == 404


def test_hospital_no_needs_a_reason_and_other_needs_a_note() -> None:
    with make_client() as c:
        lat, lon = c.get("/api/state").json()["road"]["N"][100]
        case = c.post("/api/cases", json={"lat": lat, "lon": lon, "direction": "N"}).json()
        hid = case["asks"][0]["hospital_id"]
        url = f"/api/hospitals/{hid}/respond"
        assert c.post(url, json={"case_id": case["id"], "accept": False}).status_code == 422
        assert c.post(url, json={"case_id": case["id"], "accept": False, "reason": "Other"}).status_code == 422
        r = c.post(url, json={"case_id": case["id"], "accept": False, "reason": "Other: lift out of order"})
        assert r.status_code == 200
        asks = r.json()["asks"]
        assert asks[0]["reason"] == "Other: lift out of order" and asks[1]["status"] == "pending"


def test_roadworks_endpoints() -> None:
    with make_client() as c:
        state = c.get("/api/state").json()
        assert state["traffic"]["sim"] is True and state["traffic"]["slot"] == "night"
        assert state["rules"]["hospital_one_at_a_time"] is True
        r = c.post("/api/roadworks", json={"side": "N", "from_km": 342, "to_km": 344, "kind": "closed", "minutes": 30})
        assert r.status_code == 201
        works = r.json()["roadworks"]
        assert len(works) == 1 and works[0]["kind"] == "closed" and len(works[0]["line"]) > 2
        assert c.get("/api/traffic").json()["version"] > state["traffic"]["version"]
        bad = c.post("/api/roadworks", json={"side": "N", "from_km": 342, "to_km": 342.1})
        assert bad.status_code == 422
        assert c.delete(f"/api/roadworks/{works[0]['id']}").json()["roadworks"] == []
        assert c.delete(f"/api/roadworks/{works[0]['id']}").status_code == 404


def test_reply_window_must_be_one_to_two_minutes() -> None:
    import pytest
    from pydantic import ValidationError

    assert Settings(_env_file=None).hospital_reply_timeout_s == 90
    for bad in (30, 200):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, hospital_reply_timeout_s=bad)


def isolated_client(**kw: Any) -> TestClient:
    settings = Settings(_env_file=None, sim_enabled=False, case_log_path="", **kw)
    return TestClient(create_app(settings))


def test_each_visitor_gets_a_private_world() -> None:
    a, b = {"x-session": "visitor-aaaa-1111"}, {"x-session": "visitor-bbbb-2222"}
    with isolated_client() as c:
        lat, lon = c.get("/api/state", headers=a).json()["road"]["N"][100]
        case = c.post("/api/cases", json={"lat": lat, "lon": lon, "direction": "N"}, headers=a).json()
        mine = c.get("/api/state", headers=a).json()
        theirs = c.get("/api/state", headers=b).json()
        assert [x["id"] for x in mine["cases"]] == [case["id"]]
        assert theirs["cases"] == [], "another visitor must not see this case"
        assert c.get(f"/api/cases/{case['id']}", headers=b).status_code == 404
        busy = {x["id"] for x in mine["ambulances"] if x["status"] != "available"}
        assert busy and all(x["status"] == "available" for x in theirs["ambulances"]), "own ambulances too"
        # the live feed follows the same id (?s=), and a phone joins with the same link
        with c.websocket_connect("/ws?s=visitor-aaaa-1111") as ws:
            assert [x["id"] for x in ws.receive_json()["data"]["cases"]] == [case["id"]]
        with c.websocket_connect("/ws?s=visitor-bbbb-2222") as ws:
            assert ws.receive_json()["data"]["cases"] == []
        # no id (or a bad one): the shared world, and the health check builds nothing
        assert c.get("/api/state", headers={"x-session": "x"}).json()["cases"] == []
        health = c.get("/health").json()
        assert health["ok"] is True and health["sessions"]["running"] == 3


def test_full_server_stops_the_oldest_idle_world() -> None:
    with isolated_client(max_sessions=2) as c:
        for sid in ("first-visitor-1", "second-visitor-2"):
            assert c.get("/api/traffic", headers={"x-session": sid}).status_code == 200
        lat, lon = c.get("/api/state", headers={"x-session": "first-visitor-1"}).json()["road"]["N"][100]
        c.post("/api/cases", json={"lat": lat, "lon": lon}, headers={"x-session": "second-visitor-2"})
        # a third visitor: the least recently used world nobody is watching makes room
        assert c.get("/api/traffic", headers={"x-session": "third-visitor-3"}).status_code == 200
        assert c.get("/health").json()["sessions"]["running"] == 2
        assert c.get("/api/state", headers={"x-session": "second-visitor-2"}).json()["cases"], "kept"
