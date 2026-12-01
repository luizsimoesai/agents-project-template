"""Generated Aegra config: absolute paths + CORS origins from the environment."""

import json
from pathlib import Path

from src.cli.aegra_config import write_config

BACKEND = Path(__file__).resolve().parents[2]


def test_rewrites_relative_paths_to_absolute(tmp_path: Path) -> None:
    dest = tmp_path / "aegra.json"
    write_config(BACKEND / "aegra.json", dest, cors_origins=["http://127.0.0.1:3100"])
    cfg = json.loads(dest.read_text())
    assert cfg["dependencies"] == [str(BACKEND / "src")]
    assert (
        cfg["graphs"]["basic_agent"]
        == f"{BACKEND / 'src/agent/basic_agent/graph.py'}:graph"
    )
    assert cfg["http"]["app"] == f"{BACKEND / 'src/main.py'}:app"
    assert cfg["auth"]["path"] == f"{BACKEND / 'src/auth/jwt.py'}:auth"
    for path in [cfg["http"]["app"], cfg["auth"]["path"], *cfg["graphs"].values()]:
        assert Path(path.rsplit(":", 1)[0]).is_file(), path


def test_sets_cors_origins_and_keeps_the_rest(tmp_path: Path) -> None:
    dest = tmp_path / "aegra.json"
    write_config(
        BACKEND / "aegra.json",
        dest,
        cors_origins=["https://a.example", "https://b.example"],
    )
    cors = json.loads(dest.read_text())["http"]["cors"]
    assert cors["allow_origins"] == ["https://a.example", "https://b.example"]
    assert cors["allow_credentials"] is True


def test_source_file_untouched(tmp_path: Path) -> None:
    before = (BACKEND / "aegra.json").read_text()
    write_config(BACKEND / "aegra.json", tmp_path / "x.json", cors_origins=["http://x"])
    assert (BACKEND / "aegra.json").read_text() == before


def test_main_writes_config_with_comma_separated_origins(tmp_path: Path) -> None:
    from src.cli.aegra_config import main  # noqa: PLC0415

    dest = tmp_path / "aegra.json"
    code = main(
        [
            "--src",
            str(BACKEND / "aegra.json"),
            "--out",
            str(dest),
            "--origins",
            "http://127.0.0.1:3100, https://b.example,",
        ]
    )
    assert code == 0
    cors = json.loads(dest.read_text())["http"]["cors"]
    assert cors["allow_origins"] == ["http://127.0.0.1:3100", "https://b.example"]
