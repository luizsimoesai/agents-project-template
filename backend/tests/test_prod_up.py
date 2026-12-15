"""scripts/prod-up.sh: no migration without a fresh backup.

Runs the real script with a fake ``docker`` that records each call, so the
order (and what happens when a step fails) is checked without containers.
"""

import os
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_FAKE_DOCKER = """#!/usr/bin/env bash
[ "$1 $2 $3" = "compose -f compose.prod.yml" ] || exit 9
[ "$4 $5" = "--env-file $PROD_ENV" ] || exit 9
# Drop "compose -f … --env-file …" so the log reads as the compose command.
shift 5
echo "$*" >> "$CALLS"
case "$*" in
  *to_regclass*) echo "$HAS_DATA" ;;
  run*backup*) exit "${BACKUP_EXIT:-0}" ;;
esac
"""


@pytest.fixture
def prod_up(tmp_path: Path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    docker = bin_dir / "docker"
    docker.write_text(_FAKE_DOCKER)
    docker.chmod(0o755)
    env_file = tmp_path / "prod.env"
    env_file.write_text(
        "DOMAIN=localhost\nJWT_SECRET_KEY=x\n"
        "POSTGRES_PASSWORD=x\nSECRETS_ENCRYPTION_KEY=x\n"
    )
    calls = tmp_path / "calls"

    def run(**env: str) -> tuple[int, list[str], str]:
        calls.write_text("")
        done = subprocess.run(
            [str(ROOT / "scripts" / "prod-up.sh")],
            env={
                **os.environ,
                "PATH": f"{bin_dir}:{os.environ['PATH']}",
                "PROD_ENV": str(env_file),
                "CALLS": str(calls),
                "HAS_DATA": "t",
                **env,
            },
            capture_output=True,
            text=True,
            check=False,
        )
        lines = calls.read_text().splitlines()
        steps = ["check data" if "to_regclass" in c else c for c in lines]
        return done.returncode, steps, done.stdout + done.stderr

    return run


_BUILD = ["build", "up -d --wait postgres", "check data"]
_BACKUP = "run --rm --no-deps backup once"


def test_backs_up_after_stopping_writes_and_before_migrating(prod_up) -> None:
    code, steps, _ = prod_up()
    assert code == 0
    # The API migrates when it starts, so the last step is the migration.
    assert steps == [*_BUILD, "stop web backend", _BACKUP, "up -d"]


def test_failed_backup_brings_the_old_version_back_and_stops(prod_up) -> None:
    code, steps, output = prod_up(BACKUP_EXIT="1")
    assert code != 0
    assert steps == [*_BUILD, "stop web backend", _BACKUP, "start backend web"]
    assert "Nothing was migrated" in output


def test_first_install_has_nothing_to_back_up(prod_up) -> None:
    code, steps, _ = prod_up(HAS_DATA="f")
    assert code == 0
    assert steps == [*_BUILD, "up -d"]


def test_backup_can_be_skipped_on_purpose(prod_up) -> None:
    code, steps, output = prod_up(SKIP_BACKUP="1")
    assert code == 0
    assert steps == ["build", "up -d"]
    assert "without a backup" in output


@pytest.fixture
def backup_once(tmp_path: Path):
    """deploy/backup.sh once, with a fake pg_dump and /backups → tmp_path."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    backups = tmp_path / "backups"
    backups.mkdir()
    pg_dump = bin_dir / "pg_dump"
    pg_dump.write_text('#!/usr/bin/env bash\necho "-- dump"\nexit "${DUMP_EXIT:-0}"\n')
    pg_dump.chmod(0o755)

    def run(**env: str) -> tuple[int, list[str]]:
        done = subprocess.run(
            ["/bin/bash", str(ROOT / "deploy" / "backup.sh"), "once"],
            env={
                **os.environ,
                "PATH": f"{bin_dir}:{os.environ['PATH']}",
                "BACKUP_DIR": str(backups),
                **env,
            },
            capture_output=True,
            check=False,
        )
        return done.returncode, sorted(p.name for p in backups.iterdir())

    run.dir = backups  # type: ignore[attr-defined]
    return run


def test_once_writes_one_dump_and_leaves_daily_backups_alone(backup_once) -> None:
    daily = [f"backend-2026-12-0{i}-0300.sql.gz" for i in range(1, 4)]
    for name in daily:
        (backup_once.dir / name).touch()
    code, files = backup_once(BACKUP_KEEP="1")
    assert code == 0
    assert files[:3] == daily
    assert len(files) == len(daily) + 1
    assert files[3].startswith("pre-upgrade-")


def test_once_fails_without_leaving_a_partial_dump(backup_once) -> None:
    code, files = backup_once(DUMP_EXIT="1")
    assert code != 0
    assert files == []
