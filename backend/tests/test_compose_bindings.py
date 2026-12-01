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
