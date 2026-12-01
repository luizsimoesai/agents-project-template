"""The single password rule for every flow (NIST SP 800-63B).

At least 12 characters, at most 72 bytes (bcrypt silently truncates past
that), and no composition rules. Sign-up, login, change password, the
setup wizard and the create-admin CLI all validate through this function.
"""

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_BYTES = 72


def validate_password(v: str) -> str:
    if len(v) < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters")
    if len(v.encode()) > MAX_PASSWORD_BYTES:
        raise ValueError(f"Password must be at most {MAX_PASSWORD_BYTES} bytes")
    return v
