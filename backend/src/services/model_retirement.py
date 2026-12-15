"""Announced model shutdowns (``seeds/model_retirements.yaml``).

Read-only advice for Admin → Models: a saved model is never changed.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime
from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

import yaml

from src.schemas.model_retirement import ModelRetirement

_PATH = Path(__file__).resolve().parents[2] / "seeds" / "model_retirements.yaml"


class _Entry(NamedTuple):
    date: date
    replacement: str
    source: str


@lru_cache(maxsize=1)
def _load() -> dict[tuple[str, str], _Entry]:
    data = yaml.safe_load(_PATH.read_text())
    return {
        (provider, model): _Entry(
            group["date"], group["replacement"], section["source"]
        )
        for provider, section in data.items()
        for group in section["retirements"]
        for model in group["models"]
    }


def canonical_id(model_id: str) -> str:
    """ "provider/model" and "provider:model" name the same model."""
    return ":".join(part.strip() for part in re.split(r"[:/]", model_id, maxsplit=1))


def find_retirement(
    model_id: str, *, today: date | None = None
) -> ModelRetirement | None:
    """Look up a catalogue id ("provider:model" or "provider/model")."""
    provider, *rest = re.split(r"[:/]", model_id, maxsplit=1)
    entry = _load().get((provider.strip(), rest[0].strip())) if rest else None
    if entry is None:
        return None
    today = today or datetime.now(UTC).date()
    return ModelRetirement(**entry._asdict(), shut_down=today >= entry.date)
