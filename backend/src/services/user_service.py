import uuid

from aegra_api.core.orm import get_session
from fastapi import Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.locks import FIRST_ADMIN_LOCK_ID
from src.core.security import _hash_password
from src.models.user import User
from src.schemas.user import UserCreate, UserRead, UserUpdate
from src.services.setup_service import SetupService


class UserService:
    """Handles all database operations for the User entity.

    Queries are written directly in the service (no separate repository layer).
    All methods are async because we use an AsyncSession backed by asyncpg.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def register(self, data: UserCreate, *, as_admin: bool = False) -> UserRead:
        """The ONLY way users are created (sign-up, admin back-office, CLI).

        In one transaction: take an advisory lock, count users, insert. The
        first account ever becomes admin and moves onboarding to the
        providers step. ``as_admin=True`` (create-admin CLI) also makes an
        admin, but only while no admin exists — checked under the same lock.
        Raises 409 if the email is taken or, with ``as_admin``, if an admin
        already exists.
        """
        hashed = _hash_password(data.password)  # slow: keep it outside the lock
        await self.session.execute(
            select(func.pg_advisory_xact_lock(FIRST_ADMIN_LOCK_ID))
        )
        users = (
            await self.session.execute(select(func.count()).select_from(User))
        ).scalar_one()
        admin_exists = (
            users > 0
            and (
                await self.session.execute(
                    select(User.id).where(User.is_admin.is_(True)).limit(1)
                )
            ).first()
            is not None
        )
        if as_admin and admin_exists:
            await self.session.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An admin already exists",
            )
        is_admin = users == 0 or as_admin
        user = User(  # type: ignore[call-arg]
            name=data.name,
            email=data.email,
            password_hash=hashed,
            is_admin=is_admin,
        )
        self.session.add(user)
        if is_admin and not admin_exists:
            await SetupService(self.session).mark_admin_created()
        try:
            await self.session.commit()
            await self.session.refresh(user)
        except IntegrityError as err:
            # The unique constraint on email was violated.
            await self.session.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A user with this email already exists",
            ) from err
        return UserRead.model_validate(user)

    async def _fetch_user(self, user_id: uuid.UUID) -> User:
        result = await self.session.execute(select(User).where(User.id == user_id))
        user = result.scalar_one_or_none()
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found",
            )
        return user

    async def get_user(self, user_id: uuid.UUID) -> UserRead:
        """Fetch a user by primary key and return its public representation.

        Raises 404 if no user with that ID exists.
        """
        return UserRead.model_validate(await self._fetch_user(user_id))

    async def get_user_by_email(self, email: str) -> User | None:
        """Return the raw ORM User (including password_hash) for the given email.

        This method is intentionally internal — it is only called by AuthService
        during login so it can verify the password. Never expose it via a router.
        Returns None when no matching user exists (AuthService handles the 401).
        """
        result = await self.session.execute(select(User).where(User.email == email))
        return result.scalar_one_or_none()

    async def list_users(self, skip: int = 0, limit: int = 100) -> list[UserRead]:
        """Return a paginated list of users.

        skip/limit map to SQL OFFSET/LIMIT for simple cursor-free pagination.
        """
        result = await self.session.execute(select(User).offset(skip).limit(limit))
        users = result.scalars().all()
        return [UserRead.model_validate(u) for u in users]

    async def update_user(self, user_id: uuid.UUID, data: UserUpdate) -> UserRead:
        """Apply a partial update (PATCH semantics) to an existing user.

        Only the fields that the client explicitly sent are written, so unsent
        fields keep their current value and nullable fields can be cleared by
        passing an explicit ``null``.
        Raises 404 if the user does not exist, 409 if the new email is taken.
        """
        user = await self._fetch_user(user_id)
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(user, field, value)
        try:
            await self.session.commit()
            await self.session.refresh(user)
        except IntegrityError as err:
            await self.session.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A user with this email already exists",
            ) from err
        return UserRead.model_validate(user)

    async def _assert_not_last_admin(self, user: User) -> None:
        """409 if removing ``user``'s admin power would leave no active admin.

        Runs under the same advisory lock as first-admin registration, so two
        admins demoting each other at once cannot both succeed.
        """
        if not (user.is_admin and user.is_active):
            return
        await self.session.execute(
            select(func.pg_advisory_xact_lock(FIRST_ADMIN_LOCK_ID))
        )
        others = (
            await self.session.execute(
                select(func.count())
                .select_from(User)
                .where(
                    User.is_admin.is_(True),
                    User.is_active.is_(True),
                    User.id != user.id,
                )
            )
        ).scalar_one()
        if others == 0:
            await self.session.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="At least one admin is required",
            )

    async def set_role(self, user_id: uuid.UUID, *, is_admin: bool) -> UserRead:
        """Promote or demote a user. Demoting the last active admin is a 409."""
        user = await self._fetch_user(user_id)
        if not is_admin:
            await self._assert_not_last_admin(user)
        user.is_admin = is_admin
        await self.session.commit()
        await self.session.refresh(user)
        return UserRead.model_validate(user)

    async def set_user_active(self, user_id: uuid.UUID, is_active: bool) -> UserRead:
        """Toggle the is_active flag for a user.

        Called by the activate and deactivate admin endpoints.
        Raises 404 if the user does not exist, 409 when deactivating the last
        active admin.
        """
        user = await self._fetch_user(user_id)
        if not is_active:
            await self._assert_not_last_admin(user)
        user.is_active = is_active
        await self.session.commit()
        await self.session.refresh(user)
        return UserRead.model_validate(user)

    async def delete_user(self, user_id: uuid.UUID) -> None:
        """Delete a user by primary key.

        Raises 404 if the user does not exist, 409 for the last active admin.
        """
        user = await self._fetch_user(user_id)
        await self._assert_not_last_admin(user)
        await self.session.delete(user)
        await self.session.commit()


def get_user_service(
    session: AsyncSession = Depends(get_session),
) -> UserService:
    """FastAPI dependency factory for UserService.

    FastAPI resolves the AsyncSession via Depends(get_session) and passes it
    to the service constructor, keeping the service stateless and testable.
    """
    return UserService(session)
