import uuid
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException, status
from pydantic import ValidationError

from src.schemas.llm_model import ModelCreate, ModelUpdate
from src.services.model_service import ModelService


def _make_refresh_side_effect(mock_session: AsyncMock) -> None:
    async def do_refresh(obj):
        if not getattr(obj, "created_at", None):
            obj.created_at = datetime.now(UTC)
        if not getattr(obj, "updated_at", None):
            obj.updated_at = datetime.now(UTC)

    mock_session.refresh.side_effect = do_refresh


def _make_execute_result(rows: list) -> MagicMock:
    result = MagicMock()
    scalars_mock = MagicMock()
    scalars_mock.all.return_value = rows
    result.scalars.return_value = scalars_mock
    result.scalar_one_or_none.return_value = rows[0] if rows else None
    return result


# ── create_model ──────────────────────────────────────────────────────────────


async def test_create_model_success(mock_session, model_factory):
    _make_refresh_side_effect(mock_session)
    mock_session.execute.return_value = MagicMock()
    service = ModelService(mock_session)

    data = ModelCreate(
        display_name="GPT-6.2 Sol",
        model_id="openai/gpt-6.2-sol",
        provider="openai",
    )
    result = await service.create_model(data)

    mock_session.add.assert_called_once()
    mock_session.commit.assert_awaited()
    assert result.display_name == "GPT-6.2 Sol"
    assert result.model_id == "openai/gpt-6.2-sol"


async def test_create_model_with_is_default_calls_set_default(
    mock_session, model_factory
):
    m = model_factory(model_id="openai/gpt-6.2-sol", is_active=True)
    _make_refresh_side_effect(mock_session)
    mock_session.execute.side_effect = [
        MagicMock(),  # UPDATE is_default=False
        MagicMock(),  # UPDATE is_default=True
        _make_execute_result([m]),  # SELECT for get_model
    ]
    service = ModelService(mock_session)

    data = ModelCreate(
        display_name="GPT-6.2 Sol",
        model_id="openai/gpt-6.2-sol",
        provider="openai",
        is_default=True,
    )
    result = await service.create_model(data)

    MIN_EXECUTE_CALLS = 2
    assert result.is_default is True
    assert mock_session.execute.await_count >= MIN_EXECUTE_CALLS


# ── get_model ─────────────────────────────────────────────────────────────────


async def test_get_model_found(mock_session, model_factory):
    m = model_factory(display_name="Claude", model_id="anthropic/claude-sonnet-5-5")
    mock_session.execute.return_value = _make_execute_result([m])
    service = ModelService(mock_session)

    result = await service.get_model(m.id)

    assert result.display_name == "Claude"
    assert result.model_id == "anthropic/claude-sonnet-5-5"


async def test_get_model_not_found_raises_404(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = ModelService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.get_model(uuid.uuid4())

    assert exc_info.value.status_code == status.HTTP_404_NOT_FOUND


# ── list_models ───────────────────────────────────────────────────────────────


async def test_list_active_models_excludes_inactive(mock_session, model_factory):
    active = model_factory(model_id="openai/gpt-6.2-sol", is_active=True)
    mock_session.execute.return_value = _make_execute_result([active])
    service = ModelService(mock_session)

    result = await service.list_active_models()

    assert len(result) == 1
    assert result[0].model_id == "openai/gpt-6.2-sol"


async def test_list_all_models_returns_all(mock_session, model_factory):
    models = [
        model_factory(model_id="openai/gpt-6.2-sol", is_active=True),
        model_factory(model_id="openai/gpt-3.5-turbo", is_active=False),
    ]
    mock_session.execute.return_value = _make_execute_result(models)
    service = ModelService(mock_session)

    result = await service.list_all_models()

    assert len(result) == len(models)


# ── update_model ──────────────────────────────────────────────────────────────


async def test_update_model_display_name(mock_session, model_factory):
    m = model_factory(display_name="Old Name")
    mock_session.execute.return_value = _make_execute_result([m])
    _make_refresh_side_effect(mock_session)
    service = ModelService(mock_session)

    result = await service.update_model(m.id, ModelUpdate(display_name="New Name"))

    assert result.display_name == "New Name"
    mock_session.commit.assert_awaited()


async def test_update_model_not_found_raises_404(mock_session):
    mock_session.execute.return_value = _make_execute_result([])
    service = ModelService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.update_model(uuid.uuid4(), ModelUpdate(display_name="X"))

    assert exc_info.value.status_code == status.HTTP_404_NOT_FOUND


async def test_update_model_set_default(mock_session, model_factory):
    m = model_factory(is_default=False)
    _make_refresh_side_effect(mock_session)
    mock_session.execute.side_effect = [
        _make_execute_result([m]),  # _fetch_model
        MagicMock(),  # UPDATE is_default=False
        MagicMock(),  # UPDATE is_default=True
        _make_execute_result([m]),  # SELECT for get_model in _set_default
    ]
    service = ModelService(mock_session)

    result = await service.update_model(m.id, ModelUpdate(is_default=True))

    assert result.is_default is True


async def test_set_default_does_not_call_session_begin(mock_session, model_factory):
    """Regression guard: _set_default must not open a nested transaction.

    Calling ``session.begin()`` after the autobegun transaction from
    ``session.refresh()`` in ``update_model`` raises
    ``InvalidRequestError: A transaction is already begun on this Session``
    in production. The two UPDATEs must commit through the existing
    autobegun transaction, not via a fresh ``session.begin()`` block.
    """
    m = model_factory(is_default=False)
    _make_refresh_side_effect(mock_session)
    mock_session.execute.side_effect = [
        _make_execute_result([m]),  # _fetch_model
        MagicMock(),  # UPDATE is_default=False
        MagicMock(),  # UPDATE is_default=True
        _make_execute_result([m]),  # SELECT for get_model in _set_default
    ]
    service = ModelService(mock_session)

    await service.update_model(m.id, ModelUpdate(is_default=True))

    mock_session.begin.assert_not_called()


# ── delete_model ──────────────────────────────────────────────────────────────


async def test_delete_model_success(mock_session, model_factory):
    m = model_factory(is_default=False)
    mock_session.execute.return_value = _make_execute_result([m])
    service = ModelService(mock_session)

    await service.delete_model(m.id)

    mock_session.delete.assert_awaited_once_with(m)
    mock_session.commit.assert_awaited_once()


async def test_delete_default_model_raises_409(mock_session, model_factory):
    m = model_factory(is_default=True)
    mock_session.execute.return_value = _make_execute_result([m])
    service = ModelService(mock_session)

    with pytest.raises(HTTPException) as exc_info:
        await service.delete_model(m.id)

    assert exc_info.value.status_code == status.HTTP_409_CONFLICT


# ── apply_models (setup wizard) ───────────────────────────────────────────────


async def test_apply_models_is_idempotent_and_moves_default(
    mock_session, model_factory
):
    """Existing model_ids are not re-inserted; the default moves to the chosen one."""
    from src.schemas.setup import CatalogEntryIn  # noqa: PLC0415

    existing = model_factory(model_id="openai:gpt-6.2-sol", is_default=True)
    chosen = model_factory(model_id="openai:gpt-6-luna")
    _make_refresh_side_effect(mock_session)
    lookups = iter(
        [
            _make_execute_result([existing]),  # rows already in the table
            MagicMock(),  # clear defaults
            MagicMock(),  # set default
            _make_execute_result([chosen]),  # get_model (inside _set_default)
            _make_execute_result([existing, chosen]),  # list_all_models
        ]
    )
    mock_session.execute.side_effect = lambda *_a, **_k: next(lookups)
    entries = [
        CatalogEntryIn(
            model_id="openai:gpt-6.2-sol", display_name="GPT-6.2 Sol", provider="openai"
        ),
        CatalogEntryIn(
            model_id="openai:gpt-6-luna", display_name="GPT-6 Luna", provider="openai"
        ),
    ]
    service = ModelService(mock_session)
    await service.apply_models(entries, "openai:gpt-6-luna")
    added = [c.args[0].model_id for c in mock_session.add.call_args_list]
    assert added == ["openai:gpt-6-luna"]


async def test_apply_models_rejects_default_outside_selection(mock_session):
    from src.schemas.setup import CatalogEntryIn  # noqa: PLC0415

    entries = [
        CatalogEntryIn(
            model_id="openai:gpt-6.2-sol", display_name="GPT-6.2 Sol", provider="openai"
        )
    ]
    with pytest.raises(HTTPException) as exc:
        await ModelService(mock_session).apply_models(entries, "anthropic:x")
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY
    mock_session.add.assert_not_called()


# ---------------------------------------------------------------------------
# context_window
# ---------------------------------------------------------------------------


async def test_create_model_saves_the_context_window(mock_session):
    _make_refresh_side_effect(mock_session)
    data = ModelCreate(
        display_name="Qwen",
        model_id="ollama:qwen",
        provider="ollama",
        context_window=8192,
    )

    read = await ModelService(mock_session).create_model(data)

    assert read.context_window == 8192  # noqa: PLR2004


async def test_update_model_clears_the_context_window_only_when_sent(
    mock_session, model_factory
):
    row = model_factory()
    row.context_window = 8192
    mock_session.execute.return_value = _make_execute_result([row])
    svc = ModelService(mock_session)

    await svc.update_model(row.id, ModelUpdate(display_name="New name"))
    assert row.context_window == 8192  # noqa: PLR2004

    await svc.update_model(row.id, ModelUpdate(context_window=None))
    assert row.context_window is None


@pytest.mark.parametrize("value", [0, -1, 1023, 10_000_001])
def test_context_window_out_of_range_is_refused(value):
    with pytest.raises(ValidationError):
        ModelUpdate(context_window=value)


# ---------------------------------------------------------------------------
# retiring_model_usage
# ---------------------------------------------------------------------------


async def test_counts_assistants_on_retiring_models(mock_session):
    assistants = MagicMock()
    assistants.all.return_value = [
        ("openai:gpt-4o", 2),
        ("openai/gpt-4o", 1),  # same model, the other id format
        ("openai:gpt-6-luna", 5),  # no shutdown announced
        ("openai:gpt-4.1", 4),  # answered by another server, see below
    ]
    with_base_url = MagicMock()
    with_base_url.all.return_value = [("openai:gpt-4.1",)]
    mock_session.execute.side_effect = [assistants, with_base_url]

    usage = await ModelService(mock_session).retiring_model_usage()

    assert [(u.model_id, u.assistants) for u in usage] == [("openai:gpt-4o", 3)]
    assert usage[0].retirement.replacement == "gpt-6-luna"
