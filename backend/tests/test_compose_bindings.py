"""Guards for the dev docker-compose file and .env.example network defaults.

Docker publishes ports by editing iptables directly, bypassing the host
firewall. Binding to 127.0.0.1 keeps Postgres and the API off the network.
"""

from pathlib import Path

import yaml

BACKEND = Path(__file__).resolve().parents[1]


def test_every_published_port_is_bound_to_localhost() -> None:
    compose = yaml.safe_load((BACKEND / "docker-compose.yml").read_text())
    for name, svc in compose["services"].items():
        for mapping in svc.get("ports", []):
            assert str(mapping).startswith("127.0.0.1:"), f"{name}: {mapping}"


def test_env_example_host_is_localhost() -> None:
    lines = (BACKEND / ".env.example").read_text().splitlines()
    assert "HOST=127.0.0.1" in lines


def test_compose_auth_type_defaults_to_custom() -> None:
    compose = yaml.safe_load((BACKEND / "docker-compose.yml").read_text())
    env = compose["services"]["backend"]["environment"]
    assert "AUTH_TYPE=${AUTH_TYPE:-custom}" in env


def test_image_runs_migrations_through_the_entrypoint() -> None:
    dockerfile = (BACKEND / "Dockerfile").read_text()
    assert 'ENTRYPOINT ["/app/docker-entrypoint.sh"]' in dockerfile
    assert 'CMD ["serve"]' in dockerfile
    for path in ("alembic.ini", "migrations/", "seeds/", "docker-entrypoint.sh"):
        assert f"COPY {path}" in dockerfile or path in dockerfile, path
    entry = (BACKEND / "docker-entrypoint.sh").read_text()
    assert "set -euo pipefail" in entry
    assert "alembic upgrade head" in entry
    assert "exec aegra serve --config /tmp/aegra.generated.json" in entry


def test_dockerignore_keeps_env_files_out_of_the_build_context() -> None:
    lines = (BACKEND / ".dockerignore").read_text().splitlines()
    assert ".env" in lines
    assert ".env.*" in lines
