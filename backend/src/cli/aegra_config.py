"""Generate an Aegra config from the static ``aegra.json``.

Aegra does not expand environment variables in its config, and resolves
relative paths against the config file's own directory. Writing a copy
elsewhere (E2E temp dir, production image) therefore needs absolute paths,
and CORS origins that come from the environment.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any


def _absolute(value: str, base: Path) -> str:
    """'./src/x.py:attr' → '/abs/src/x.py:attr'; non-relative values unchanged."""
    if not value.startswith("."):
        return value
    path, sep, attr = value.partition(":")
    return f"{(base / path).resolve()}{sep}{attr}"


def write_config(src: Path, dest: Path, *, cors_origins: list[str]) -> None:
    cfg: dict[str, Any] = json.loads(src.read_text())
    base = src.resolve().parent
    cfg["dependencies"] = [_absolute(d, base) for d in cfg.get("dependencies", [])]
    cfg["graphs"] = {k: _absolute(v, base) for k, v in cfg.get("graphs", {}).items()}
    http = cfg.setdefault("http", {})
    if "app" in http:
        http["app"] = _absolute(http["app"], base)
    http.setdefault("cors", {})["allow_origins"] = cors_origins
    if "path" in cfg.get("auth", {}):
        cfg["auth"]["path"] = _absolute(cfg["auth"]["path"], base)
    dest.write_text(json.dumps(cfg, indent=2) + "\n")


def cors_origins_from_env(public_url: str, extra: str) -> list[str]:
    """PUBLIC_URL first, then CORS_ORIGINS (comma-separated); no trailing '/',
    no empties, no duplicates."""
    origins: list[str] = []
    for raw in [public_url, *extra.split(",")]:
        origin = raw.strip().rstrip("/")
        if origin and origin not in origins:
            origins.append(origin)
    return origins


def main(argv: list[str] | None = None) -> int:
    """Defaults come from the environment, which is how the image runs it:
    AEGRA_SOURCE_CONFIG (default: the repo's aegra.json), AEGRA_GENERATED_CONFIG
    (default /tmp/aegra.generated.json), PUBLIC_URL and CORS_ORIGINS."""
    import argparse  # noqa: PLC0415

    default_src = os.environ.get("AEGRA_SOURCE_CONFIG") or str(
        Path(__file__).resolve().parents[2] / "aegra.json"
    )
    default_out = os.environ.get("AEGRA_GENERATED_CONFIG", "/tmp/aegra.generated.json")
    parser = argparse.ArgumentParser(
        description="Write an Aegra config with absolute paths and CORS origins."
    )
    parser.add_argument("--src", type=Path, default=Path(default_src))
    parser.add_argument("--out", type=Path, default=Path(default_out))
    parser.add_argument(
        "--origins",
        help="Comma-separated CORS origins (default: PUBLIC_URL + CORS_ORIGINS)",
    )
    args = parser.parse_args(argv)
    if args.origins is not None:
        origins = cors_origins_from_env("", args.origins)
    else:
        origins = cors_origins_from_env(
            os.environ.get("PUBLIC_URL", ""), os.environ.get("CORS_ORIGINS", "")
        )
    if not origins:
        print(
            "Set PUBLIC_URL (e.g. https://agents.example.com) or CORS_ORIGINS "
            "so the web app may call the API.",
            file=sys.stderr,
        )
        return 2
    write_config(args.src, args.out, cors_origins=origins)
    print(f"Wrote {args.out} (CORS: {', '.join(origins)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
