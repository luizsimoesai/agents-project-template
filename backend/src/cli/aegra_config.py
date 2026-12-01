"""Generate an Aegra config from the static ``aegra.json``.

Aegra does not expand environment variables in its config, and resolves
relative paths against the config file's own directory. Writing a copy
elsewhere (E2E temp dir, production image) therefore needs absolute paths,
and CORS origins that come from the environment.
"""

from __future__ import annotations

import json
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


def main(argv: list[str] | None = None) -> int:
    import argparse  # noqa: PLC0415

    default_src = Path(__file__).resolve().parents[2] / "aegra.json"
    parser = argparse.ArgumentParser(
        description="Write an Aegra config with absolute paths."
    )
    parser.add_argument("--src", type=Path, default=default_src)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--origins", required=True, help="Comma-separated CORS origins")
    args = parser.parse_args(argv)
    origins = [o.strip() for o in args.origins.split(",") if o.strip()]
    write_config(args.src, args.out, cors_origins=origins)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
