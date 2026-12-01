"""One password rule (NIST 800-63B): 12+ chars, <= 72 bytes, no composition."""

import pytest
from pydantic import ValidationError

from src.schemas.auth import LoginRequest, PasswordChangeRequest
from src.schemas.password import MIN_PASSWORD_LENGTH, validate_password
from src.schemas.user import UserCreate

_MIN = 12


def test_minimum_is_twelve() -> None:
    assert MIN_PASSWORD_LENGTH == _MIN


@pytest.mark.parametrize("pw", ["a" * 11, ""])
def test_rejects_short(pw: str) -> None:
    with pytest.raises(ValueError, match="at least 12"):
        validate_password(pw)


def test_accepts_twelve() -> None:
    assert validate_password("a" * 12) == "a" * 12


def test_rejects_over_72_bytes() -> None:
    # 37 two-byte characters = 74 bytes, but only 37 characters.
    with pytest.raises(ValueError, match="72 bytes"):
        validate_password("é" * 37)


def test_no_composition_rules() -> None:
    assert validate_password("aaaaaaaaaaaa")


def _base(model: type, field: str) -> dict[str, str]:
    data = {
        UserCreate: {"name": "N", "email": "a@b.co", "password": ""},
        LoginRequest: {"email": "a@b.co", "password": ""},
        PasswordChangeRequest: {"current_password": "x", "new_password": ""},
    }[model]
    return {**data, field: "a" * 11}


@pytest.mark.parametrize(
    ("model", "field"),
    [
        (UserCreate, "password"),
        (LoginRequest, "password"),
        (PasswordChangeRequest, "new_password"),
    ],
)
def test_every_schema_uses_policy(model: type, field: str) -> None:
    with pytest.raises(ValidationError, match="at least 12"):
        model(**_base(model, field))
