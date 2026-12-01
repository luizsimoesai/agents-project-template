from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, field_validator

from src.schemas.password import validate_password


class LoginRequest(BaseModel):
    email: EmailStr
    password: str

    @field_validator("password")
    @classmethod
    def password_policy(cls, v: str) -> str:
        return validate_password(v)


class TokenPair(BaseModel):
    """Internal: a fresh access + refresh token pair issued by AuthService.

    Routes split this so the access token goes in the JSON body and the
    refresh token is set as an HttpOnly cookie — never returned to JavaScript.
    """

    access_token: str
    refresh_token: str
    expires_in: int  # seconds until the access_token expires


class AccessTokenResponse(BaseModel):
    """Public response after login/refresh.

    The refresh token is intentionally absent: it is delivered as an
    HttpOnly; Secure; SameSite=Lax cookie scoped to /api/v1/auth, so JS
    code (and any successful XSS) cannot read it.
    """

    access_token: str
    token_type: str = "bearer"
    expires_in: int


class TokenPayload(BaseModel):
    sub: str  # user_id as string
    exp: datetime
    type: Literal["access", "refresh"]
    jti: str | None = None  # only set on refresh tokens; rotated on every use


class PasswordChangeRequest(BaseModel):
    """Body schema for POST /api/v1/auth/change-password.

    The new_password rule is the shared policy in src.schemas.password.
    current_password has no length rule — it must just match what is in
    the database, which the service enforces by bcrypt-verifying it.
    """

    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def password_policy(cls, v: str) -> str:
        return validate_password(v)
