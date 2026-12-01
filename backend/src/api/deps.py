"""Shared route dependencies."""

import uuid

from aegra_api.core.orm import get_session
from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.security import _verify_password
from src.models.user import User


class PasswordVerifier:
    """Re-checks the caller's password for sensitive actions.

    Each sensitive request carries ``current_password`` in its body; there is
    no server-side "recently confirmed" state and no time window. A wrong
    password is a 403, and the routes using this are rate-limited, so
    failures count against the limit.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def verify(self, user_id: uuid.UUID, password: str) -> None:
        result = await self.session.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None or not _verify_password(password, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Password confirmation failed",
            )


def get_password_verifier(
    session: AsyncSession = Depends(get_session),
) -> PasswordVerifier:
    return PasswordVerifier(session)
