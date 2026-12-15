"""Warnings about saved models that a provider is shutting down."""

from datetime import date

import pytest

from src.schemas.llm_model import ModelRead
from src.services.catalog import catalogue_path, load_seed_catalogue
from src.services.model_retirement import find_retirement

_BEFORE = date(2026, 12, 15)
_AFTER = date(2027, 1, 14)


@pytest.mark.parametrize("model_id", ["openai:gpt-4o", "openai/gpt-4o-mini"])
def test_knows_announced_shutdowns_in_both_id_formats(model_id: str) -> None:
    found = find_retirement(model_id, today=_BEFORE)
    assert found is not None
    assert found.date == date(2027, 1, 14)
    assert found.replacement == "gpt-6-luna"
    assert found.source == "https://developers.openai.com/api/docs/deprecations"
    assert found.shut_down is False


def test_is_shut_down_from_the_announced_day() -> None:
    found = find_retirement("openai:gpt-4o", today=_AFTER)
    assert found is not None
    assert found.shut_down is True


@pytest.mark.parametrize(
    "model_id",
    [
        "openai:gpt-6-luna",
        "ollama:gpt-4o",  # another provider's model of the same name
        "openrouter:openai/gpt-4o-mini",  # has its own schedule
        "gpt-4o",  # no provider
    ],
)
def test_says_nothing_about_other_models(model_id: str) -> None:
    assert find_retirement(model_id, today=_BEFORE) is None


def test_model_read_carries_the_warning(model_factory) -> None:
    read = ModelRead.model_validate(model_factory(model_id="openai:gpt-4o"))
    assert read.model_dump(mode="json")["retirement"]["date"] == "2027-01-14"


def test_no_warning_when_another_server_answers(model_factory) -> None:
    """With a base_url the model runs somewhere with its own schedule."""
    model = model_factory(model_id="openai:gpt-4o", base_url="https://llm.example.com")
    assert ModelRead.model_validate(model).retirement is None


def test_the_curated_catalogue_offers_no_model_being_shut_down() -> None:
    entries = load_seed_catalogue(catalogue_path("DEVELOPMENT"))
    retiring = [e["model_id"] for e in entries if find_retirement(str(e["model_id"]))]
    assert retiring == []
