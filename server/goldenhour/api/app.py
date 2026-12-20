from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .. import __version__
from ..engine import Conflict, Engine, NotFound
from ..engine.notify import SmsGateway
from .routes import router
from .sessions import Sessions
from .settings import Settings, get_settings


def create_app(settings: Settings | None = None, engine: Engine | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(threadName)s %(name)s: %(message)s")
        loop = asyncio.get_running_loop()
        if engine is not None:
            sessions = Sessions.single(engine, loop)
        else:
            cfg = settings.engine_config()
            if settings.isolate_sessions:
                # many small worlds instead of one: a smaller route cache each
                cfg = replace(cfg, route_cache_size=min(cfg.route_cache_size, 1024))
            sms = SmsGateway(
                settings.sms_gateway_url,
                settings.sms_gateway_user,
                settings.sms_gateway_password,
                settings.sms_allowlist,
                settings.sms_enabled,
            )
            sessions = Sessions(
                lambda: Engine.demo(cfg, sms=sms),
                loop,
                isolate=settings.isolate_sessions,
                max_sessions=settings.max_sessions,
                idle_s=settings.session_idle_s,
            )
        app.state.sessions, app.state.settings = sessions, settings
        await run_in_threadpool(sessions.start)

        async def reap() -> None:
            while True:
                await asyncio.sleep(60)
                with contextlib.suppress(Exception):
                    await run_in_threadpool(sessions.reap)

        reaper = asyncio.create_task(reap())
        try:
            yield
        finally:
            reaper.cancel()
            await run_in_threadpool(sessions.close_all)

    app = FastAPI(title="Crash2Care API", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_list,
        allow_origin_regex=settings.cors_origin_regex or None,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(NotFound)
    async def not_found(_: Request, exc: NotFound) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.exception_handler(Conflict)
    async def conflict(_: Request, exc: Conflict) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.exception_handler(ValueError)
    async def bad_value(_: Request, exc: ValueError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=422)

    app.include_router(router)
    return app


app = create_app()
