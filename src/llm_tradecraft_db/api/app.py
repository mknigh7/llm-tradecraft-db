"""The application factory.

Run with:
    uvicorn --factory llm_tradecraft_db.api.app:create_app
"""

import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import Engine

from llm_tradecraft_db.api import errors
from llm_tradecraft_db.api.deps import OVER_LIMIT_LOOKUPS
from llm_tradecraft_db.api.ratelimit import RateLimiter, Recent
from llm_tradecraft_db.api.routes import (
    attack,
    campaigns,
    curation,
    entities,
    evidence,
    feeds,
    figures,
    health,
    jobs,
    keys,
    reports,
    reruns,
    search,
    techniques,
)
from llm_tradecraft_db.config import Settings, get_settings
from llm_tradecraft_db.db.migrations import require_head
from llm_tradecraft_db.db.session import make_engine, make_session_factory


def create_app(settings: Settings | None = None, engine: Engine | None = None) -> FastAPI:
    """Build the API. Given no engine, it makes one and disposes of it at shutdown."""
    settings = settings or get_settings()
    owned = engine is None
    if engine is None:
        engine = make_engine(
            settings.database_url,
            pool_size=settings.api_db_pool_size,
            max_overflow=settings.api_db_max_overflow,
            pool_timeout=settings.api_db_pool_timeout_seconds,
            pool_pre_ping=True,
        )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        try:
            # Refuse to serve against a schema the code was not written for.
            require_head(engine)
            yield
        finally:
            if owned:
                engine.dispose()

    app = FastAPI(
        title="llm-tradecraft-db",
        version="0.1.0",
        lifespan=lifespan,
        # Design 8.4 lists the unauthenticated pages; these two are not on it.
        redoc_url=None,
        swagger_ui_oauth2_redirect_url=None,
    )
    app.state.session_factory = make_session_factory(engine)
    app.state.settings = settings
    app.state.uploads_in_progress = 0
    # Taken without waiting by a check of a feed's address, which fetches
    # inside the request; handlers run in threads, hence a semaphore.
    app.state.feed_check_permits = threading.BoundedSemaphore(settings.feed_check_concurrency)
    app.state.key_limiter = RateLimiter(
        settings.rate_limit_requests, settings.rate_limit_window_seconds
    )
    app.state.failed_auth_limiter = RateLimiter(
        settings.failed_auth_limit, settings.failed_auth_window_seconds
    )
    # How many keys an address at its limit may still have looked up and
    # rejected in a window: what a usable key is let through at costs the
    # database no more than this.
    app.state.over_limit_lookups = RateLimiter(
        settings.failed_auth_limit * OVER_LIMIT_LOOKUPS, settings.failed_auth_window_seconds
    )
    # The hashes of the keys that were rejected lately, so that one retried
    # from an address at its limit is not looked up each time.
    app.state.rejected_keys = Recent(settings.failed_auth_window_seconds)
    errors.install(app)
    app.include_router(health.router)
    app.include_router(keys.router)
    app.include_router(jobs.router)
    app.include_router(attack.router)
    app.include_router(reports.router)
    app.include_router(reports.upload_router)
    app.include_router(figures.router)
    app.include_router(evidence.router)
    app.include_router(search.router)
    app.include_router(techniques.router)
    app.include_router(entities.router)
    app.include_router(curation.router)
    app.include_router(reruns.router)
    app.include_router(campaigns.router)
    app.include_router(feeds.router)
    return app
