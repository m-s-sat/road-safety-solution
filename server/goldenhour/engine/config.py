from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class EngineConfig:
    """Everything the engine needs to know. The API fills it from the environment."""

    # threads and data structures
    shards: int = 4
    io_workers: int = 8
    strict_lock_order: bool = True
    lock_timeout_s: float = 2.0
    tick_s: float = 0.1
    route_cache_size: int = 4096
    grid_cell_m: float = 1000.0

    # response rules
    ambulance_accept_timeout_s: float = 60.0
    hospital_reply_timeout_s: float = 90.0  # per hospital: they are asked one at a time
    hospital_candidates: int = 10
    ambulance_candidates: int = 8
    alert_radius_m: float = 2000.0
    no_ambulance_retry_s: float = 30.0
    cover_limit_s: float = 600.0
    traffic_slot: str | None = None  # None: follow the clock in India; tests pin a slot
    public_app_url: str = "http://localhost:3000"

    # simulation
    sim_enabled: bool = True
    sim_speed: float = 4.0
    sim_tick_s: float = 1.0
    sim_auto_respond: bool = True
    sim_manual_ambulance: str = "AMB-12"
    sim_manual_hospital: str = "H-MCH"
    sim_scene_s: float = 90.0
    sim_reply_scale: float = 1.0  # tests shrink how long simulated people take to answer
    sim_seed: int = 42

    case_log_path: str | None = None
