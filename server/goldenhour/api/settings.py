from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from ..engine.config import EngineConfig


SERVER_DIR = Path(__file__).resolve().parents[2]


def env_file() -> Path:
    """server/.env for development, server/.env.prod when the host sets APP_ENV=production.

    The file is found from this module's own path, so it does not matter which folder the
    server is started from. Real environment variables always win over the file, so a host's
    dashboard (Render) can override any value and holds the secrets, which never go in a file.
    """
    prod = os.environ.get("APP_ENV", "").strip().lower() in ("production", "prod")
    return SERVER_DIR / (".env.prod" if prod else ".env")


class Settings(BaseSettings):
    """Read from the environment, then server/.env (or server/.env.prod in production)."""

    model_config = SettingsConfigDict(env_file=env_file(), env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000"
    # phones on the same Wi-Fi open the app at the laptop's address (live tests)
    cors_origin_regex: str = r"https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?"
    public_app_url: str = "http://localhost:3000"

    engine_shards: int = 4
    io_workers: int = 8
    strict_lock_order: bool = True
    lock_timeout_s: float = 2.0
    timer_tick_ms: int = 100
    route_cache_size: int = 4096
    grid_cell_m: float = 1000.0

    ambulance_accept_timeout_s: float = 60.0
    # one hospital is asked at a time; each gets this long to answer (1 to 2 minutes)
    hospital_reply_timeout_s: float = Field(90.0, ge=60.0, le=120.0)
    hospital_candidates: int = 10
    ambulance_candidates: int = 8
    alert_radius_m: float = 2000.0
    no_ambulance_retry_s: float = 30.0
    cover_limit_s: float = 600.0

    sim_enabled: bool = True
    sim_speed: float = 4.0
    sim_tick_s: float = 1.0
    sim_auto_respond: bool = True
    sim_manual_ambulance: str = "AMB-12"
    sim_manual_hospital: str = "H-MCH"
    sim_scene_s: float = 90.0
    sim_seed: int = 42

    sms_enabled: bool = False
    sms_gateway_url: str = ""
    sms_gateway_user: str = ""
    sms_gateway_password: str = ""
    sms_allowed_numbers: str = ""
    sms_webhook_token: str = ""

    case_log_path: str = "var/cases.jsonl"

    # one private demo world per visitor (api/sessions.py)
    isolate_sessions: bool = True
    max_sessions: int = 25  # worlds running at once; about 2-10 MB each
    session_idle_s: float = 1800.0  # a world nobody has looked at for this long is stopped
    sms_session: str = ""  # whose world an SMS report opens a case in (empty: the shared one)

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sms_allowlist(self) -> list[str]:
        return [n.strip() for n in self.sms_allowed_numbers.split(",") if n.strip()]

    def engine_config(self) -> EngineConfig:
        return EngineConfig(
            shards=self.engine_shards,
            io_workers=self.io_workers,
            strict_lock_order=self.strict_lock_order,
            lock_timeout_s=self.lock_timeout_s,
            tick_s=self.timer_tick_ms / 1000,
            route_cache_size=self.route_cache_size,
            grid_cell_m=self.grid_cell_m,
            ambulance_accept_timeout_s=self.ambulance_accept_timeout_s,
            hospital_reply_timeout_s=self.hospital_reply_timeout_s,
            hospital_candidates=self.hospital_candidates,
            ambulance_candidates=self.ambulance_candidates,
            alert_radius_m=self.alert_radius_m,
            no_ambulance_retry_s=self.no_ambulance_retry_s,
            cover_limit_s=self.cover_limit_s,
            public_app_url=self.public_app_url,
            sim_enabled=self.sim_enabled,
            sim_speed=self.sim_speed,
            sim_tick_s=self.sim_tick_s,
            sim_auto_respond=self.sim_auto_respond,
            sim_manual_ambulance=self.sim_manual_ambulance,
            sim_manual_hospital=self.sim_manual_hospital,
            sim_scene_s=self.sim_scene_s,
            sim_seed=self.sim_seed,
            case_log_path=self.case_log_path or None,
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
