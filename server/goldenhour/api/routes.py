from __future__ import annotations

import hmac
import re
import time
from typing import Annotated, Any

import anyio
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from ..engine import Engine
from .hub import DROP
from .schemas import (
    AutopilotIn,
    BedsIn,
    CameraCrashIn,
    CrashIn,
    DeviceIn,
    GoingIn,
    LiveTestIn,
    LocationIn,
    NotesIn,
    ReplyIn,
    RoadworksIn,
)
from .sessions import PUBLIC, Session, Sessions, SessionsFull
from .settings import Settings

router = APIRouter()


def session_id(request: Request) -> str | None:
    return request.headers.get("x-session") or request.query_params.get("s")


def get_session(request: Request) -> Session:
    """The caller's own demo world (see sessions.py). A sync dependency, so FastAPI runs it
    on a worker thread: building a new world there does not block the event loop."""
    try:
        return request.app.state.sessions.get(session_id(request))
    except SessionsFull as exc:
        raise HTTPException(503, str(exc)) from exc


SessionDep = Annotated[Session, Depends(get_session)]


def get_engine(session: SessionDep) -> Engine:
    return session.engine


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


EngineDep = Annotated[Engine, Depends(get_engine)]

# Sync handlers run on FastAPI's worker threads, which may block on a shard's answer.


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    sessions: Sessions = request.app.state.sessions
    if session_id(request) is None and sessions.isolate:
        # the host's health check: answer without building a world for it
        return {"ok": True, "sessions": sessions.stats()}
    s = get_session(request)
    return {**s.engine.stats(), "live_clients": s.hub.clients, "sessions": sessions.stats()}


@router.get("/api/state")
def state(e: EngineDep) -> dict[str, Any]:
    return e.snapshot()


@router.post("/api/cases", status_code=201)
def report_crash(body: CrashIn, e: EngineDep) -> dict[str, Any]:
    return e.report_crash(
        body.lat, body.lon, direction=body.direction, answers=body.answers.model_dump(), source=body.source,
        client_id=body.client_id,
    )


@router.get("/api/cases/{case_id}")
def get_case(case_id: str, e: EngineDep) -> dict[str, Any]:
    return e.get_case(case_id)


@router.post("/api/cases/{case_id}/going")
def going(case_id: str, body: GoingIn, e: EngineDep) -> dict[str, Any]:
    """Only people who tap "I'm going" get a route: the server makes none for anyone else."""
    return e.helper_going(case_id, body.device_id, body.lat, body.lon)


@router.post("/api/cases/{case_id}/worse")
def worse(case_id: str, e: EngineDep) -> dict[str, Any]:
    return e.worse(case_id)


@router.post("/api/cases/{case_id}/onboard")
def onboard(case_id: str, e: EngineDep) -> dict[str, Any]:
    return e.onboard(case_id)


@router.post("/api/cases/{case_id}/arrived")
def arrived(case_id: str, e: EngineDep) -> dict[str, Any]:
    return e.arrived_by_hand(case_id)


@router.post("/api/cases/{case_id}/notes")
def notes(case_id: str, body: NotesIn, e: EngineDep) -> dict[str, Any]:
    return e.add_notes(case_id, body.notes)


@router.post("/api/cases/{case_id}/rebook")
def rebook(case_id: str, e: EngineDep) -> dict[str, Any]:
    return e.rebook(case_id)


@router.post("/api/ambulances/{aid}/respond")
def ambulance_respond(aid: str, body: ReplyIn, e: EngineDep) -> dict[str, Any]:
    if not body.accept and not body.reason:
        raise HTTPException(422, "Pick a reason to decline: it is reported to the operator")
    return e.ambulance_reply(aid, body.case_id, body.accept, body.reason)


@router.post("/api/ambulances/{aid}/location")
def ambulance_location(aid: str, body: LocationIn, e: EngineDep) -> dict[str, Any]:
    """A GPS fix from the phone in the ambulance (test drive only)."""
    return e.ambulance_location(aid, body.lat, body.lon)


@router.delete("/api/ambulances/{aid}/location")
def ambulance_gps_off(aid: str, e: EngineDep) -> dict[str, Any]:
    """The phone stopped sharing its GPS: the simulator drives the ambulance again."""
    return e.ambulance_gps_off(aid)


@router.post("/api/hospitals/{hid}/respond")
def hospital_respond(hid: str, body: ReplyIn, e: EngineDep) -> dict[str, Any]:
    reason = (body.reason or "").strip()
    if not body.accept:
        if not reason:
            raise HTTPException(422, "Pick a reason to say no: it goes on the hospital's record")
        note = reason.partition(":")[2].strip()
        if reason.lower().startswith("other") and len(note) < 3:
            raise HTTPException(422, "Write a short note for 'Other'")
    return e.hospital_reply(hid, body.case_id, body.accept, reason or None)


@router.get("/api/traffic")
def traffic(e: EngineDep) -> dict[str, Any]:
    """Time slot, traffic factors (simulated) and roadworks."""
    return e.traffic_view()


@router.post("/api/roadworks", status_code=201)
def add_roadworks(body: RoadworksIn, e: EngineDep) -> dict[str, Any]:
    """The operator marks a stretch slow or closed. Routes change at once; an ambulance
    already driving through a newly closed stretch is re-routed."""
    return e.add_roadworks(body.side, body.from_km, body.to_km, body.kind, body.minutes)


@router.delete("/api/roadworks/{wid}")
def clear_roadworks(wid: str, e: EngineDep) -> dict[str, Any]:
    return e.clear_roadworks(wid)


@router.post("/api/hospitals/{hid}/beds")
def hospital_beds(hid: str, body: BedsIn, e: EngineDep) -> dict[str, Any]:
    return e.set_beds(hid, body.free, body.total)


@router.get("/api/first-aid")
def first_aid(
    e: EngineDep,
    severity: Annotated[str, Query(pattern="^(critical|serious|minor)$")] = "critical",
    lang: Annotated[str, Query(max_length=5)] = "en",
) -> dict[str, Any]:
    return e.first_aid(severity, lang)


@router.get("/api/planning")
def planning(e: EngineDep, slot: str = "eve") -> dict[str, Any]:
    return e.planning(slot)


@router.post("/api/devices")
def register_device(body: DeviceIn, e: EngineDep) -> dict[str, Any]:
    return e.register_device(body.device_id, body.lat, body.lon, body.lang, body.phone)


@router.post("/api/sim/crash", status_code=201)
def simulate_crash(e: EngineDep) -> dict[str, Any]:
    return e.simulate_crash()


@router.get("/api/sim/autopilot")
def get_autopilot(e: EngineDep) -> dict[str, Any] | None:
    return e.sim.autopilot.view() if e.sim else None


@router.post("/api/sim/autopilot")
def set_autopilot(body: AutopilotIn, e: EngineDep) -> dict[str, Any]:
    """Autopilot: a new simulated crash every few seconds, with every role played by the
    simulator, so the whole story runs by itself."""
    return e.set_autopilot(body.on, body.every_s, body.speed)


@router.post("/api/live-test", status_code=201)
def live_test(body: LiveTestIn, e: EngineDep) -> dict[str, Any]:
    """A real case the team plays by hand (driver phone AMB-12, the hospital desk, the alert)."""
    return e.live_test_case(body.km, body.direction)


# the text must start with CRASH ("no crash at 342" is not a report); the direction may be
# N/S, NB/SB or North/South, and a km stone has at most one decimal
SMS_LATLON = re.compile(
    r"^\s*CRASH\s+(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)(?:\s+([NS])(?:B|OUTH|ORTH)?\b)?", re.IGNORECASE
)
SMS_KM = re.compile(r"^\s*CRASH\s+(?:KM\s*)?(\d{3}(?:\.\d)?)\s+([NS])(?:B|OUTH|ORTH)?\b", re.IGNORECASE)
MAX_LIVE_CLIENTS = 200  # screens connected at once; more are turned away (they retry)


@router.post("/api/cameras/{camera_id}/crash", status_code=201)
def camera_crash(camera_id: str, body: CameraCrashIn, e: EngineDep) -> dict[str, Any]:
    """A camera's crash alert, sent only after the operator confirmed it. No video is sent."""
    return e.camera_crash(camera_id, body.score)


@router.post("/api/sms/inbound")
async def sms_inbound(request: Request, token: str = "") -> dict[str, Any]:
    """Webhook from the SMS gateway: a report sent by text when there is no data network.

    Accepted texts: "CRASH 16.59480,80.89882 N" (GPS works without a network) or
    "CRASH 342 N" (km stone and direction). The gateway's payload shape varies by version,
    so the message text is looked for in a few common places.
    """
    settings: Settings = request.app.state.settings
    if not settings.sms_webhook_token or not hmac.compare_digest(token.encode(), settings.sms_webhook_token.encode()):
        raise HTTPException(403, "Bad webhook token")
    try:
        body = await request.json()
    except ValueError:
        return {"ok": False, "reason": "Not JSON"}
    payload = body.get("payload", body) if isinstance(body, dict) else {}
    if not isinstance(payload, dict):
        return {"ok": False, "reason": "Unknown payload"}
    sessions: Sessions = request.app.state.sessions
    try:
        e: Engine = (await run_in_threadpool(sessions.get, settings.sms_session or PUBLIC)).engine
    except SessionsFull:
        return {"ok": False, "reason": "Server busy"}
    # only the team's own phones may open a case by text (the gateway number is public)
    sender = str(payload.get("phoneNumber") or payload.get("sender") or payload.get("from") or "")
    if sender not in e.sms.allowlist:
        return {"ok": False, "reason": "Sender is not one of the team's test phones"}
    text = str(payload.get("message") or payload.get("text") or "")
    if m := SMS_LATLON.search(text):
        lat, lon, side = float(m.group(1)), float(m.group(2)), (m.group(3) or "").upper() or None
    elif m := SMS_KM.search(text):
        km, side = float(m.group(1)), m.group(2).upper()
        lo, hi = e.world.km_range
        if not lo <= km <= hi:
            return {"ok": False, "reason": f"km must be between {lo} and {hi}"}
        lat, lon = e.graph.pts[e.graph.node_at_km(km, side)]
    else:
        return {"ok": False, "reason": "Send 'CRASH <lat>,<lon> <N|S>' or 'CRASH <km> <N|S>' (direction needed with km)"}
    view = await run_in_threadpool(lambda: e.report_crash(lat, lon, direction=side, source="sms"))
    return {"ok": True, "case_id": view["id"]}


@router.websocket("/ws")
async def live(ws: WebSocket) -> None:
    sessions: Sessions = ws.app.state.sessions
    await ws.accept()
    try:
        session = await run_in_threadpool(sessions.get, ws.query_params.get("s"))
    except SessionsFull:
        await ws.close(code=1013)  # try again later
        return
    hub, e = session.hub, session.engine
    if sessions.stats()["live_clients"] >= MAX_LIVE_CLIENTS:
        await ws.close(code=1013)
        return
    q = hub.join()

    async def send(stop: anyio.CancelScope) -> None:
        snap = await run_in_threadpool(e.snapshot)
        await ws.send_json({"kind": "snapshot", "data": snap, "now": time.time()})
        while True:
            msg = await q.get()
            if msg is DROP:
                await ws.close(code=1013)
                break
            await ws.send_json(msg)
        stop.cancel()

    async def listen(stop: anyio.CancelScope) -> None:
        # Clients send nothing, but reading is how a close (or a server shutdown) is noticed.
        # Without it this handler would wait on the queue forever and block --reload.
        while (await ws.receive())["type"] != "websocket.disconnect":
            pass
        stop.cancel()

    try:
        async with anyio.create_task_group() as tg:
            tg.start_soon(send, tg.cancel_scope)
            tg.start_soon(listen, tg.cancel_scope)
    except WebSocketDisconnect:
        pass
    finally:
        hub.leave(q)
        session.seen = time.monotonic()  # idle from now, not from when it connected
