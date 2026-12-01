from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from src.api.routes.auth import router as auth_router
from src.api.routes.models import router as models_router
from src.api.routes.providers import router as providers_router
from src.api.routes.setup import router as setup_router
from src.api.routes.setup import warn_if_unclaimed
from src.api.routes.users import router as users_router
from src.core.rate_limit import limiter
from src.core.settings import settings


async def _count_users() -> int:
    from aegra_api.core.orm import get_session  # noqa: PLC0415
    from sqlalchemy import func, select  # noqa: PLC0415

    from src.models.user import User  # noqa: PLC0415

    async for session in get_session():
        return int(
            (await session.execute(select(func.count()).select_from(User))).scalar_one()
        )
    return 0  # pragma: no cover


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Aegra wraps this lifespan in its own (see merge_lifespans), so the
    # database is ready here. on_event handlers are rejected by Aegra.
    await warn_if_unclaimed(
        is_production=settings.is_production, count_users=_count_users
    )
    yield


app = FastAPI(lifespan=lifespan)
# Register the shared limiter so @limiter.limit(...) decorators on routes
# resolve, and install slowapi's middleware + 429 handler.
app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)


@app.exception_handler(RateLimitExceeded)
async def _rate_limit_handler(_request: object, exc: RateLimitExceeded) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={"detail": f"Rate limit exceeded: {exc.detail}"},
    )


@app.exception_handler(RequestValidationError)
async def _validation_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    # FastAPI's default 422 echoes the submitted value ("input"), which would
    # send an API key or password straight back. Keep only where and why.
    return JSONResponse(
        status_code=422,
        content={
            "detail": [
                {
                    "type": e.get("type"),
                    "loc": list(e.get("loc", ())),
                    "msg": e.get("msg"),
                }
                for e in exc.errors()
            ]
        },
    )


@app.get("/")
async def root() -> dict[str, str]:
    return {"message": "FastAPI is running!"}


# All auth endpoints live under /api/v1/auth (no JWT required).
app.include_router(auth_router, prefix="/api/v1")

# All user CRUD endpoints live under /api/v1/users (JWT required on all routes).
app.include_router(users_router, prefix="/api/v1")

# All model catalog endpoints live under /api/v1/models.
app.include_router(models_router, prefix="/api/v1")

# LLM provider credentials (admin only; writes require current_password).
app.include_router(providers_router, prefix="/api/v1")

# Browser onboarding: public status, admin-only wizard endpoints.
app.include_router(setup_router, prefix="/api/v1")
