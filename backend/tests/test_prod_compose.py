"""Guards for the production stack (compose.prod.yml, deploy/, scripts/prod-env.sh)."""

import hashlib
import os
import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "prod-env.sh"


def _compose() -> dict[str, Any]:
    data: dict[str, Any] = yaml.safe_load((ROOT / "compose.prod.yml").read_text())
    return data


def test_only_web_publishes_ports() -> None:
    services = _compose()["services"]
    assert set(services) == {"postgres", "backend", "web", "backup"}
    published = {name for name, svc in services.items() if svc.get("ports")}
    assert published == {"web"}


def test_every_service_has_a_healthcheck() -> None:
    for name, svc in _compose()["services"].items():
        assert "healthcheck" in svc, name


def test_web_waits_for_a_healthy_backend() -> None:
    web = _compose()["services"]["web"]
    assert web["depends_on"]["backend"]["condition"] == "service_healthy"


def test_backend_is_production_and_not_on_the_public_network() -> None:
    backend = _compose()["services"]["backend"]
    assert backend["networks"] == ["internal"]
    assert "ENV_MODE=PRODUCTION" in backend["environment"]
    assert "POSTGRES_HOST=postgres" in backend["environment"]


def test_prod_env_and_backups_are_gitignored() -> None:
    lines = (ROOT / ".gitignore").read_text().splitlines()
    assert "/.env.prod" in lines
    assert "/backups/" in lines


def test_caddy_routes() -> None:
    caddy = (ROOT / "deploy" / "Caddyfile").read_text()
    assert "{$DOMAIN}" in caddy
    assert "handle /api/v1/*" in caddy
    assert "handle_path /langgraph/*" in caddy
    assert "flush_interval -1" in caddy
    assert "try_files {path} /index.html" in caddy


def _run(env_file: Path) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PROD_ENV": str(env_file)}
    return subprocess.run(
        [str(SCRIPT)], env=env, capture_output=True, text=True, check=False
    )


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_prod_env_first_run_creates_file_and_stops(tmp_path: Path) -> None:
    env_file = tmp_path / ".env.prod"
    first = _run(env_file)
    assert first.returncode == 1
    assert "Fill DOMAIN in" in first.stdout
    assert "back up" in first.stdout.lower()
    text = env_file.read_text()
    for name in ("JWT_SECRET_KEY", "POSTGRES_PASSWORD", "SECRETS_ENCRYPTION_KEY"):
        assert f"{name}=\n" not in text, name
    assert "COOKIE_SECURE=true" in text


def test_prod_env_never_overwrites(tmp_path: Path) -> None:
    env_file = tmp_path / ".env.prod"
    _run(env_file)
    env_file.write_text(
        env_file.read_text().replace("DOMAIN=\n", "DOMAIN=example.com\n")
    )
    before = _digest(env_file)
    assert _run(env_file).returncode == 0
    assert _run(env_file).returncode == 0
    assert _digest(env_file) == before


def test_prod_env_names_missing_keys_without_values(tmp_path: Path) -> None:
    env_file = tmp_path / ".env.prod"
    env_file.write_text(
        "DOMAIN=example.com\nJWT_SECRET_KEY=\nPOSTGRES_PASSWORD=s3cr3t-value\n"
    )
    result = _run(env_file)
    assert result.returncode == 1
    out = result.stdout + result.stderr
    assert "JWT_SECRET_KEY" in out
    assert "SECRETS_ENCRYPTION_KEY" in out
    assert "s3cr3t-value" not in out


@pytest.mark.parametrize(
    ("target", "runs"),
    [
        # test_prod_up.py checks that the script uses compose.prod.yml.
        ("prod-up", "scripts/prod-up.sh"),
        ("prod-down", "compose.prod.yml"),
        ("prod-logs", "compose.prod.yml"),
        ("prod-create-admin", "compose.prod.yml"),
    ],
)
def test_make_has_prod_targets(target: str, runs: str) -> None:
    out = subprocess.run(
        ["make", "-n", target], cwd=ROOT, capture_output=True, text=True, check=False
    )
    assert out.returncode == 0, out.stderr
    assert runs in out.stdout


def test_backend_passes_db_user_and_name_explicitly() -> None:
    # Aegra's own settings default POSTGRES_USER to "postgres"; ours to "backend".
    env = _compose()["services"]["backend"]["environment"]
    assert "POSTGRES_USER=${POSTGRES_USER:-backend}" in env
    assert "POSTGRES_DB=${POSTGRES_DB:-backend}" in env


def test_root_dockerignore_keeps_secrets_out_of_the_web_build() -> None:
    # The web image builds with the repo root as context and COPYs frontend/;
    # Vite would read frontend/.env.local and inline its VITE_* values.
    lines = (ROOT / ".dockerignore").read_text().splitlines()
    for pattern in ("**/.env", "**/.env.*", "**/node_modules", ".env.prod", "backups"):
        assert pattern in lines, pattern
    assert "!**/.env.example" in lines


def test_web_healthcheck_uses_ipv4_loopback() -> None:
    # In the Caddy image "localhost" resolves to ::1; the admin API is IPv4-only.
    test = " ".join(_compose()["services"]["web"]["healthcheck"]["test"])
    assert "http://127.0.0.1:2019/config/" in test


def test_backend_trusts_caddys_forwarded_for() -> None:
    # Rate limits key on the client IP. Behind Caddy every request comes from
    # Caddy's address unless uvicorn trusts X-Forwarded-For; the backend is
    # only reachable on the internal network, so trusting it is safe.
    env = _compose()["services"]["backend"]["environment"]
    assert "FORWARDED_ALLOW_IPS=*" in env
    assert "ports" not in _compose()["services"]["backend"]


def test_ci_check_job_runs_the_database_tests() -> None:
    # The first-admin race test is skipped without TEST_DATABASE_URL.
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text()
    check = ci.split("  fresh-clone:")[0]
    assert "TEST_DATABASE_URL=" in check


def test_backups_are_private_to_their_owner() -> None:
    script = (ROOT / "deploy" / "backup.sh").read_text()
    assert "umask 077" in script


def test_smoke_script_refuses_a_real_domain(tmp_path: Path) -> None:
    env_file = tmp_path / ".env.prod"
    env_file.write_text(
        "DOMAIN=agents.example.com\nJWT_SECRET_KEY=x\n"
        "POSTGRES_PASSWORD=y\nSECRETS_ENCRYPTION_KEY=z\n"
    )
    result = subprocess.run(
        [str(ROOT / "scripts" / "ci-prod-smoke.sh")],
        env={**os.environ, "PROD_ENV": str(env_file), "PATH": "/usr/bin:/bin"},
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "only runs against DOMAIN=localhost" in result.stderr
