"""Two simultaneous first sign-ups on a real Postgres must yield ONE admin.

Needs a live server: set TEST_DATABASE_URL to an asyncpg URL of any database
on it (e.g. postgresql+asyncpg://backend:pw@127.0.0.1:5432/backend). The test
creates and drops its own throwaway database there. Skipped otherwise.
"""

import asyncio
import os
import uuid
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from src.models.app_settings import AppSettings
from src.models.llm_model import LLMModel  # noqa: F401 — registers table
from src.models.user import User, table_registry
from src.schemas.user import UserCreate
from src.services.user_service import UserService

pytestmark = pytest.mark.db

_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture
async def engine() -> AsyncIterator[AsyncEngine]:
    if not _URL:
        pytest.skip("needs Postgres: set TEST_DATABASE_URL")
    name = f"app_test_{uuid.uuid4().hex[:12]}"
    admin = create_async_engine(_URL, isolation_level="AUTOCOMMIT")
    try:
        async with admin.connect() as conn:
            await conn.execute(text(f'CREATE DATABASE "{name}"'))
    except OSError:
        await admin.dispose()
        pytest.skip("needs Postgres: TEST_DATABASE_URL is unreachable")
    eng = create_async_engine(make_url(_URL).set(database=name))
    async with eng.begin() as conn:
        await conn.run_sync(table_registry.metadata.create_all)
        await conn.execute(
            text(
                "INSERT INTO app_settings (id, onboarding_status, onboarding_step) "
                "VALUES (1, 'pending', 'account')"
            )
        )
    yield eng
    await eng.dispose()
    async with admin.connect() as conn:
        await conn.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
    await admin.dispose()


async def test_concurrent_first_signups_create_one_admin(engine: AsyncEngine) -> None:
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def signup(i: int) -> bool:
        async with factory() as session:
            data = UserCreate(
                name=f"U{i}",
                email=f"u{i}@example.com",
                password="correct-horse-battery",
            )
            return (await UserService(session).register(data)).is_admin

    results = await asyncio.gather(*(signup(i) for i in range(4)))
    assert sorted(results) == [False, False, False, True]
    async with factory() as session:
        admins = (
            await session.execute(
                select(func.count()).select_from(User).where(User.is_admin.is_(True))
            )
        ).scalar_one()
        row = await session.get(AppSettings, 1)
    assert admins == 1
    assert row is not None
    assert row.onboarding_status == "in_progress"
