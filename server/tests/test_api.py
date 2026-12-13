from __future__ import annotations

from fastapi.testclient import TestClient

from goldenhour.api.app import create_app
from goldenhour.api.settings import Settings
from goldenhour.engine import Engine, build_demo_world

from .conftest import FAST


def make_client() -> TestClient:
    settings = Settings(_env_file=None, sms_webhook_token="t0k", sim_enabled=False)
    return TestClient(create_app(settings, engine=Engine(FAST, build_demo_world(seed=7))))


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
    with make_client() as c:
        assert c.post("/api/sms/inbound", json={"message": "CRASH 342 N"}).status_code == 403
        r = c.post("/api/sms/inbound?token=t0k", json={"event": "sms:received", "payload": {"message": "crash km 342 s"}})
        assert r.json()["ok"] is True
        r = c.post("/api/sms/inbound?token=t0k", json={"payload": {"message": "CRASH 16.59480,80.89882 N"}})
        assert r.json()["ok"] is True
        assert c.post("/api/sms/inbound?token=t0k", json={"message": "hello"}).json()["ok"] is False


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
