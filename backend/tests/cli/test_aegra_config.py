"""Generated Aegra config: absolute paths + CORS origins from the environment."""

import json
from pathlib import Path

import pytest

from src.cli.aegra_config import cors_origins_from_env, main, write_config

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


def test_unused_server_features_stay_off_in_the_generated_config(
    tmp_path: Path,
) -> None:
    """Webhooks let a user make the server call a URL without url_guard; Aegra
    0.14 mounts an MCP endpoint by default. The generated copy is what runs in
    production, so it must keep both switches."""
    dest = tmp_path / "aegra.json"
    write_config(BACKEND / "aegra.json", dest, cors_origins=["http://x"])
    http = json.loads(dest.read_text())["http"]
    assert http["disable_webhooks"] is True
    assert http["disable_mcp"] is True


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


def test_cors_origins_combine_dedupe_and_strip() -> None:
    assert cors_origins_from_env(
        "https://agents.example.com/",
        " https://agents.example.com, https://admin.example.com/ ,,",
    ) == ["https://agents.example.com", "https://admin.example.com"]
    assert cors_origins_from_env("", "") == []


def test_main_reads_origins_and_paths_from_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    out = tmp_path / "generated.json"
    monkeypatch.setenv("PUBLIC_URL", "https://agents.example.com")
    monkeypatch.setenv("CORS_ORIGINS", "https://other.example.com")
    monkeypatch.setenv("AEGRA_SOURCE_CONFIG", str(BACKEND / "aegra.json"))
    monkeypatch.setenv("AEGRA_GENERATED_CONFIG", str(out))
    assert main([]) == 0
    cfg = json.loads(out.read_text())
    assert cfg["http"]["cors"]["allow_origins"] == [
        "https://agents.example.com",
        "https://other.example.com",
    ]
    assert cfg["http"]["cors"]["allow_credentials"] is True


def test_main_without_any_origin_fails_readably(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.delenv("PUBLIC_URL", raising=False)
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    monkeypatch.setenv("AEGRA_GENERATED_CONFIG", str(tmp_path / "g.json"))
    assert main([]) == 2  # noqa: PLR2004
    assert "Set PUBLIC_URL" in capsys.readouterr().err
