"""Contract tests for the root Makefile (the single entry point for commands)."""

import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
MAKEFILE = ROOT / "Makefile"

TARGETS = [
    "help",
    "setup",
    "dev",
    "dev-back",
    "dev-front",
    "db-up",
    "db-down",
    "migrate",
    "migration",
    "test",
    "lint",
    "format",
    "check",
    "e2e",
    "build",
    "reset-db",
    "create-admin",
    "prod-up",
    "prod-down",
    "prod-logs",
    "prod-create-admin",
    "clean",
]
_ANSI = re.compile(r"\x1b\[[0-9;]*m")


def _make(*args: str, **kw: object) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["make", "--no-print-directory", "-C", str(ROOT), *args],
        capture_output=True,
        text=True,
        check=False,
        **kw,  # type: ignore[arg-type]
    )


def test_help_is_default_and_lists_every_target() -> None:
    out = _ANSI.sub("", _make().stdout)
    for target in TARGETS:
        assert re.search(rf"(?<![\w-]){re.escape(target)}(?![\w-])", out), target


def test_every_target_is_phony() -> None:
    text = MAKEFILE.read_text().replace("\\\n", " ")
    phony = set(" ".join(re.findall(r"^\.PHONY:(.*)$", text, re.M)).split())
    declared = set(re.findall(r"^([a-z][a-z-]*):", text, re.M))
    assert declared <= phony, declared - phony


def test_every_target_has_a_description() -> None:
    text = MAKEFILE.read_text()
    for target in TARGETS:
        assert re.search(rf"^{re.escape(target)}:.*## \S", text, re.M), target


def test_no_taskipy_left() -> None:
    assert "taskipy" not in (ROOT / "backend" / "pyproject.toml").read_text()


def test_bootstrap_removed() -> None:
    assert not (ROOT / "backend" / "src" / "cli" / "bootstrap.py").exists()


def test_reset_db_refuses_production(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text("ENV_MODE=PRODUCTION\n")
    result = _make("reset-db", "FORCE=1", f"BACKEND_ENV={env}")
    assert result.returncode != 0
    assert "PRODUCTION" in result.stdout + result.stderr


@pytest.mark.parametrize("value", ["PRODUCTION # comment", "production"])
def test_reset_db_refuses_production_variants(tmp_path: Path, value: str) -> None:
    env = tmp_path / ".env"
    env.write_text(f"ENV_MODE={value}\n")
    result = _make("reset-db", "FORCE=1", f"BACKEND_ENV={env}")
    assert result.returncode != 0


def test_reset_db_requires_typed_yes(tmp_path: Path) -> None:
    env = tmp_path / ".env"
    env.write_text("ENV_MODE=LOCAL\n")
    result = _make("reset-db", f"BACKEND_ENV={env}", input="no\n")
    assert result.returncode != 0
    assert "Aegra" in result.stdout


def test_migration_requires_name() -> None:
    result = _make("migration")
    assert result.returncode != 0
    assert 'name="' in result.stdout + result.stderr
