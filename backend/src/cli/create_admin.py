"""Create the first admin without a browser.

    make create-admin email=you@example.com password='…'
    ADMIN_EMAIL=… ADMIN_PASSWORD=… uv run python -m src.cli.create_admin

Goes through ``UserService.register(as_admin=True)`` — the same path as
browser sign-up — so the advisory lock and password policy apply. Does
nothing if an admin already exists. Never prints the password.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from collections.abc import Callable, Sequence
from contextlib import AbstractAsyncContextManager
from typing import Any

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.models.user import User
from src.schemas.user import UserCreate
from src.services.user_service import UserService

SessionFactory = Callable[[], AbstractAsyncContextManager[AsyncSession]]

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_USAGE = 2
_ALREADY = "Admin already exists. Nothing to do."


def _default_session_factory() -> SessionFactory:
    from src.core.settings import settings  # noqa: PLC0415 — reads .env lazily

    return async_sessionmaker(
        create_async_engine(settings.db_url), expire_on_commit=False
    )


def _validation_message(err: ValidationError) -> str:
    return "; ".join(str(e["msg"]).removeprefix("Value error, ") for e in err.errors())


async def run(
    email: str, password: str, name: str | None, *, session_factory: SessionFactory
) -> int:
    try:
        data = UserCreate(email=email, password=password, name=name or "Admin")
    except ValidationError as err:
        print(_validation_message(err), file=sys.stderr)
        return EXIT_USAGE

    async with session_factory() as session:
        admin = await session.execute(
            select(User.id).where(User.is_admin.is_(True)).limit(1)
        )
        if admin.first() is not None:
            print(_ALREADY)
            return EXIT_OK
        try:
            user = await UserService(session).register(data, as_admin=True)
        except HTTPException as exc:
            if exc.detail == "An admin already exists":
                print(_ALREADY)
                return EXIT_OK
            print(exc.detail, file=sys.stderr)
            return EXIT_ERROR
    print(f"Created admin {user.email}.")
    return EXIT_OK


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create the first admin account.")
    parser.add_argument("--email", default=os.environ.get("ADMIN_EMAIL") or None)
    parser.add_argument("--password", default=os.environ.get("ADMIN_PASSWORD") or None)
    parser.add_argument("--name", default=os.environ.get("ADMIN_NAME") or None)
    args = parser.parse_args(argv)
    if not args.email or not args.password:
        print(
            "Set ADMIN_EMAIL and ADMIN_PASSWORD (or pass --email/--password).",
            file=sys.stderr,
        )
        return EXIT_USAGE
    kwargs: dict[str, Any] = {"session_factory": _default_session_factory()}
    return asyncio.run(run(args.email, args.password, args.name, **kwargs))


if __name__ == "__main__":
    raise SystemExit(main())
