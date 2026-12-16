from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from typing import Any

import pytest

from goldenhour.engine import Engine, EngineConfig, build_demo_world

FAST = EngineConfig(
    shards=3,
    tick_s=0.01,
    ambulance_accept_timeout_s=0.4,
    hospital_reply_timeout_s=0.5,
    no_ambulance_retry_s=5.0,
    traffic_slot="night",  # drive times must not depend on when the tests run
    sim_enabled=False,  # tests answer for every driver and hospital themselves
    case_log_path=None,
)


def wait_for(pred: Callable[[], Any], timeout: float = 3.0) -> Any:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        value = pred()
        if value:
            return value
        time.sleep(0.01)
    raise AssertionError("condition not met in time")


@pytest.fixture(scope="session")
def world_factory() -> Callable[[], Any]:
    return lambda: build_demo_world(seed=7)


@pytest.fixture
def engine(world_factory: Callable[[], Any]) -> Iterator[Engine]:
    e = Engine(FAST, world_factory())
    e.start()
    yield e
    e.stop()


def crash_at(e: Engine, km: float = 342.0, side: str = "N", **answers: bool) -> dict[str, Any]:
    lat, lon = e.graph.pts[e.graph.node_at_km(km, side)]
    return e.report_crash(lat, lon, direction=side, answers=answers or {"awake": True, "breathing": True, "heavy_bleeding": True})
