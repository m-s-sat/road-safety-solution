from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .. import __version__
from ..engine import Conflict, Engine, NotFound
from ..engine.notify import SmsGateway
from .hub import Hub
from .routes import router
from .settings import Settings, get_settings


def create_app(settings: Settings | None = None, engine: Engine | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(threadName)s %(name)s: %(message)s")
        eng = engine or Engine.demo(
            settings.engine_config(),
            sms=SmsGateway(
                settings.sms_gateway_url,
                settings.sms_gateway_user,
                settings.sms_gateway_password,
                settings.sms_allowlist,
                settings.sms_enabled,
            ),
        )
        hub = Hub(asyncio.get_running_loop())
        unsubscribe = eng.bus.subscribe(hub.publish_threadsafe)
        app.state.engine, app.state.hub, app.state.settings = eng, hub, settings
        eng.start()
        try:
            yield
        finally:
            unsubscribe()
            eng.stop()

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
