"""Tests for the .env helpers used by make setup / make prod-up."""

import base64
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from src.cli.env_setup import (
    DEV_DEFAULTS,
    PROD_DEFAULTS,
    ensure_env,
    is_placeholder,
    main,
    parse_env_file,
    update_env_file,
)


def test_parse_env_file_basic(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("FOO=bar\nBAZ=qux\n")
    assert parse_env_file(f) == {"FOO": "bar", "BAZ": "qux"}


def test_parse_env_file_skips_comments_and_blanks(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("# header\n\nFOO=bar\n# BAR=commented\nBAZ=qux\n")
    assert parse_env_file(f) == {"FOO": "bar", "BAZ": "qux"}


def test_parse_env_file_handles_equals_in_value(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("DSN=postgresql://u:p@h/db?foo=bar\n")
    assert parse_env_file(f) == {"DSN": "postgresql://u:p@h/db?foo=bar"}


def test_parse_env_file_missing_file_returns_empty(tmp_path: Path) -> None:
    assert parse_env_file(tmp_path / "does-not-exist") == {}


def test_update_env_file_creates_missing_file(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    update_env_file(f, {"NEW": "value"})
    assert f.read_text() == "NEW=value\n"


def test_update_env_file_replaces_existing_value(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("FOO=old\nBAR=keep\n")
    update_env_file(f, {"FOO": "new"})
    text = f.read_text()
    assert "FOO=new\n" in text
    assert "FOO=old" not in text
    assert "BAR=keep\n" in text


def test_update_env_file_uncomments_commented_key(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("# FOO=template\nBAR=keep\n")
    update_env_file(f, {"FOO": "real"})
    text = f.read_text()
    assert "FOO=real\n" in text
    assert "# FOO=template" not in text
    assert "BAR=keep\n" in text


def test_update_env_file_appends_unknown_key(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("FOO=bar\n")
    update_env_file(f, {"NEW": "v"})
    text = f.read_text()
    assert text == "FOO=bar\nNEW=v\n"


def test_update_env_file_preserves_comments_and_order(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text(
        "# header\nFOO=bar\n\n# section\nBAZ=qux\n",
    )
    update_env_file(f, {"NEW": "v"})
    text = f.read_text()
    # Original lines untouched, NEW appended
    assert text == "# header\nFOO=bar\n\n# section\nBAZ=qux\nNEW=v\n"


def test_update_env_file_multiple_updates(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("# FOO=tmpl\nBAR=old\n")
    update_env_file(f, {"FOO": "f", "BAR": "b", "NEW": "n"})
    text = f.read_text()
    assert "FOO=f\n" in text
    assert "BAR=b\n" in text
    assert "NEW=n\n" in text
    assert "BAR=old" not in text
    assert "# FOO=tmpl" not in text


def test_update_env_file_no_duplicate_when_both_present(tmp_path: Path) -> None:
    f = tmp_path / ".env"
    f.write_text("# FOO=template\nFOO=existing\n")
    update_env_file(f, {"FOO": "new"})
    text = f.read_text()
    assert text.count("FOO=") == 1
    assert "FOO=new\n" in text


# --- is_placeholder (moved from test_helpers.py) ---


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("", True),
        ("   ", True),
        ("sk-...", True),
        ("pk-...", True),
        ("your-key-here", True),
        ("...", True),
        ("sk-realbutfake", False),
        ("sk-abc123XYZdef456", False),
        ("anything-else", False),
    ],
)
def test_is_placeholder(value: str, expected: bool) -> None:
    assert is_placeholder(value) is expected


# --- ensure_env ---

_EXAMPLE = (
    "# header\n"
    "JWT_SECRET_KEY=\n"
    "POSTGRES_PASSWORD=\n"
    "# SECRETS_ENCRYPTION_KEY=\n"
    "HOST=127.0.0.1\n"
)


def _example(tmp_path: Path) -> Path:
    p = tmp_path / ".env.example"
    p.write_text(_EXAMPLE)
    return p


def test_ensure_env_copies_example_and_fills_secrets(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    filled = ensure_env(env, _example(tmp_path), defaults=DEV_DEFAULTS)
    assert filled == [
        "JWT_SECRET_KEY",
        "POSTGRES_PASSWORD",
        "SECRETS_ENCRYPTION_KEY",
        "COOKIE_SECURE",
    ]
    values = parse_env_file(env)
    assert all(values[k] for k in filled)
    assert values["HOST"] == "127.0.0.1"
    assert env.read_text().startswith("# header\n")


def test_ensure_env_fills_only_missing(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text("JWT_SECRET_KEY=" + "a" * 64 + "\nPOSTGRES_PASSWORD=keep-me\n")
    filled = ensure_env(env, _example(tmp_path), defaults=DEV_DEFAULTS)
    values = parse_env_file(env)
    assert values["JWT_SECRET_KEY"] == "a" * 64
    assert values["POSTGRES_PASSWORD"] == "keep-me"
    assert "JWT_SECRET_KEY" not in filled
    assert "SECRETS_ENCRYPTION_KEY" in filled


def test_ensure_env_is_idempotent(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    ensure_env(env, _example(tmp_path), defaults=DEV_DEFAULTS)
    before = env.read_bytes()
    assert ensure_env(env, _example(tmp_path), defaults=DEV_DEFAULTS) == []
    assert env.read_bytes() == before


def test_generated_values_have_expected_shape(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    ensure_env(env, _example(tmp_path), defaults=DEV_DEFAULTS)
    values = parse_env_file(env)
    assert re.fullmatch(r"[0-9a-f]{64}", values["JWT_SECRET_KEY"])
    assert len(base64.b64decode(values["SECRETS_ENCRYPTION_KEY"], validate=True)) == 32  # noqa: PLR2004
    assert re.fullmatch(r"[A-Za-z0-9_-]{32,}", values["POSTGRES_PASSWORD"])
    assert values["COOKIE_SECURE"] == "false"


def test_cookie_secure_not_overridden_when_present(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text("COOKIE_SECURE=true\n")
    filled = ensure_env(env, _example(tmp_path), defaults=DEV_DEFAULTS)
    assert "COOKIE_SECURE" not in filled
    assert parse_env_file(env)["COOKIE_SECURE"] == "true"


def test_prod_defaults_never_touch_cookie_secure(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    filled = ensure_env(env, _example(tmp_path), defaults=PROD_DEFAULTS)
    assert "COOKIE_SECURE" not in filled
    assert "COOKIE_SECURE" not in parse_env_file(env)


def test_two_runs_generate_different_secrets(tmp_path: Path) -> None:
    a, b = tmp_path / "a", tmp_path / "b"
    ensure_env(a, _example(tmp_path), defaults=DEV_DEFAULTS)
    ensure_env(b, _example(tmp_path), defaults=DEV_DEFAULTS)
    assert parse_env_file(a)["JWT_SECRET_KEY"] != parse_env_file(b)["JWT_SECRET_KEY"]


def test_main_prints_names_never_values(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    env = tmp_path / ".env"
    code = main(["--env", str(env), "--example", str(_example(tmp_path))])
    assert code == 0
    out = capsys.readouterr().out
    assert "✓ generated JWT_SECRET_KEY" in out
    for value in parse_env_file(env).values():
        if len(value) > 8:  # noqa: PLR2004
            assert value not in out


def test_main_missing_example_fails(tmp_path: Path) -> None:
    code = main(["--env", str(tmp_path / ".env"), "--example", str(tmp_path / "x")])
    assert code == 1


def test_import_does_not_load_settings(tmp_path: Path) -> None:
    out = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys, src.cli.env_setup; print('src.core.settings' in sys.modules)",
        ],
        cwd=Path(__file__).resolve().parents[2],
        env={"PATH": os.environ["PATH"], "APP_ENV_FILE": str(tmp_path / "none")},
        capture_output=True,
        text=True,
        check=True,
    )
    assert out.stdout.strip() == "False"
