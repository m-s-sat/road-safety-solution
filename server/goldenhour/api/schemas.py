from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field

Lat = Field(ge=-90, le=90)
Lon = Field(ge=-180, le=180)


class AnswersIn(BaseModel):
    awake: bool | None = None
    breathing: bool | None = None
    heavy_bleeding: bool | None = None
    trapped: bool | None = None


class CrashIn(BaseModel):
    lat: float = Lat
    lon: float = Lon
    direction: Literal["N", "S"] | None = None
    answers: AnswersIn = AnswersIn()
    source: Literal["report", "detector"] = "report"
    # made by the phone once per report, so a resend from its outbox does not open a second case
    client_id: str | None = Field(default=None, min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class CameraCrashIn(BaseModel):
    score: float | None = Field(default=None, ge=0, le=1)


class AutopilotIn(BaseModel):
    on: bool | None = None
    every_s: float | None = Field(default=None, ge=10, le=600)
    speed: float | None = Field(default=None, ge=1, le=8)


class LiveTestIn(BaseModel):
    km: float | None = None
    direction: Literal["N", "S"] | None = None


class ReplyIn(BaseModel):
    case_id: str = Field(min_length=1, max_length=20)
    accept: bool
    reason: str | None = Field(default=None, max_length=120)


class RoadworksIn(BaseModel):
    side: Literal["N", "S"]
    from_km: float = Field(ge=0, le=2000)
    to_km: float = Field(ge=0, le=2000)
    kind: Literal["slow", "closed"] = "closed"
    minutes: float = Field(default=120, ge=1, le=1440)


class LocationIn(BaseModel):
    lat: float = Lat
    lon: float = Lon


class GoingIn(BaseModel):
    device_id: str = Field(min_length=4, max_length=64)
    lat: float = Lat
    lon: float = Lon


class NotesIn(BaseModel):
    notes: list[Annotated[str, Field(max_length=200)]] = Field(default_factory=list, max_length=12)


class BedsIn(BaseModel):
    free: int = Field(ge=0, le=999)
    total: int = Field(ge=0, le=999)


class DeviceIn(BaseModel):
    device_id: str = Field(min_length=4, max_length=64)
    lat: float = Lat
    lon: float = Lon
    lang: str = Field(default="en", max_length=5)
    phone: str | None = Field(default=None, max_length=20)
