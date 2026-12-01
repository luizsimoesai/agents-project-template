"""Fill-only-missing ``.env`` setup used by ``make setup`` and ``make prod-up``.

Run with ``uv run python -m src.cli.env_setup [--env PATH] [--example PATH]
[--profile dev|prod]``. It copies the example file when the target is
missing, then generates every secret whose value is empty or a placeholder.
Existing values are never overwritten, and secret values are never printed.

This module must not import ``src.core.settings``: Settings refuses to boot
without the very secrets this module creates.
"""

from __future__ import annotations

import argparse
import base64
import secrets
import shutil
import sys
from collections.abc import Callable, Mapping
from pathlib import Path

_PLACEHOLDER_VALUES = frozenset({"", "...", "sk-...", "pk-...", "your-key-here"})

_BACKEND_ROOT = Path(__file__).resolve().parents[2]


def _hex32() -> str:
    return secrets.token_hex(32)


def _master_key() -> str:
    return base64.b64encode(secrets.token_bytes(32)).decode()


def _db_password() -> str:
    # URL-safe so it survives inside the asyncpg DSN without escaping.
    return secrets.token_urlsafe(24)


PROD_DEFAULTS: Mapping[str, Callable[[], str]] = {
    "JWT_SECRET_KEY": _hex32,
    "POSTGRES_PASSWORD": _db_password,
    "SECRETS_ENCRYPTION_KEY": _master_key,
}

# COOKIE_SECURE=false is needed for the refresh cookie over plain HTTP in dev.
# It is only written when the key is absent from the file (see ensure_env).
DEV_DEFAULTS: Mapping[str, Callable[[], str]] = {
    **PROD_DEFAULTS,
    "COOKIE_SECURE": lambda: "false",
}

_ONLY_IF_ABSENT = frozenset({"COOKIE_SECURE"})


def is_placeholder(value: str) -> bool:
    """Return True if ``value`` looks like an unconfigured placeholder.

    Used by every step to decide whether to skip-or-prompt. Whitespace-only
    and the canonical placeholder strings count as placeholder; real keys
    (even fake-looking ones like 'sk-realbutfake') do not.
    """
    return value.strip() in _PLACEHOLDER_VALUES


def parse_env_file(path: Path) -> dict[str, str]:
    """Parse a ``.env`` file into a ``{key: value}`` dict.

    Skips blank lines and comments. Splits on the FIRST ``=`` only, so
    values containing ``=`` (URLs, query strings) are preserved verbatim.
    Returns ``{}`` if the file does not exist.
    """
    if not path.exists():
        return {}
    result: dict[str, str] = {}
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        result[key.strip()] = value
    return result


def update_env_file(path: Path, updates: dict[str, str]) -> None:
    """Apply ``updates`` to a ``.env`` file in place.

    For each ``(key, value)``:

    * If an uncommented ``KEY=...`` line exists, its value is replaced.
    * If only a commented ``# KEY=...`` line exists, that line is rewritten
      as an uncommented assignment with the new value.
    * Otherwise the assignment is appended to the end of the file.

    Comments, blank lines, and line order are preserved for everything not
    being updated. Creates the file (with just the new assignments) if it
    does not yet exist.
    """
    if not path.exists():
        path.write_text("".join(f"{k}={v}\n" for k, v in updates.items()))
        return

    new_lines: list[str] = []
    handled: set[str] = set()
    for raw in path.read_text().splitlines(keepends=True):
        replaced = False
        stripped = raw.lstrip()
        # Strip trailing newline for matching but keep for emission.
        body = stripped.rstrip("\n")
        for key, value in updates.items():
            if key in handled:
                continue
            # Uncommented KEY=...
            if body.startswith(f"{key}="):
                new_lines.append(f"{key}={value}\n")
                handled.add(key)
                replaced = True
                break
            # Commented "# KEY=..." (optional whitespace after the #).
            if body.startswith("#"):
                rest = body.lstrip("#").lstrip()
                if rest.startswith(f"{key}="):
                    new_lines.append(f"{key}={value}\n")
                    handled.add(key)
                    replaced = True
                    break
        if not replaced:
            # Suppress uncommented assignment lines for keys already handled
            # (avoids duplicates when both a commented and uncommented version
            # of the same key appear in the file).
            if "=" in body and not body.startswith("#"):
                line_key = body.split("=", 1)[0].strip()
                if line_key in handled:
                    continue
            new_lines.append(raw)

    for key, value in updates.items():
        if key not in handled:
            new_lines.append(f"{key}={value}\n")

    path.write_text("".join(new_lines))


def ensure_env(
    env_path: Path,
    example_path: Path,
    *,
    defaults: Mapping[str, Callable[[], str]],
) -> list[str]:
    """Create ``env_path`` from the example if needed and fill missing secrets.

    Returns the NAMES of the keys that were filled (never the values).
    A key counts as missing when it is absent, empty, or a placeholder;
    keys in ``_ONLY_IF_ABSENT`` are filled only when completely absent.
    """
    if not env_path.exists():
        if not example_path.exists():
            raise FileNotFoundError(f"{example_path} not found")
        shutil.copyfile(example_path, env_path)
    current = parse_env_file(env_path)
    updates: dict[str, str] = {}
    for key, make in defaults.items():
        if key in _ONLY_IF_ABSENT:
            if key not in current:
                updates[key] = make()
        elif is_placeholder(current.get(key, "")):
            updates[key] = make()
    if updates:
        update_env_file(env_path, updates)
    return list(updates)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.cli.env_setup")
    parser.add_argument("--env", type=Path, default=_BACKEND_ROOT / ".env")
    parser.add_argument("--example", type=Path, default=_BACKEND_ROOT / ".env.example")
    parser.add_argument("--profile", choices=("dev", "prod"), default="dev")
    args = parser.parse_args(argv)
    defaults = DEV_DEFAULTS if args.profile == "dev" else PROD_DEFAULTS
    try:
        filled = ensure_env(args.env, args.example, defaults=defaults)
    except FileNotFoundError as err:
        print(f"Error: {err}", file=sys.stderr)
        return 1
    for name in filled:
        print(f"  ✓ generated {name}")
    if not filled:
        print(f"  ✓ {args.env.name} already complete")
    return 0


if __name__ == "__main__":
    sys.exit(main())
