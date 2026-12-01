from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

OnboardingStatus = Literal["pending", "in_progress", "skipped", "done"]
OnboardingStep = Literal["account", "providers", "models", "assistant", "summary"]


class SetupStatus(BaseModel):
    """Public onboarding status. Booleans and the step only — nothing else."""

    model_config = ConfigDict(extra="forbid")

    needs_admin: bool
    onboarding_status: OnboardingStatus
    onboarding_step: OnboardingStep
    has_models: bool


class SetupProgress(BaseModel):
    status: OnboardingStatus
    step: OnboardingStep


class CatalogEntryIn(BaseModel):
    """A model the admin picked in the wizard's "Pick models" step."""

    model_id: str = Field(min_length=1)
    display_name: str = Field(min_length=1)
    provider: str = Field(min_length=1)
    description: str | None = None


class CatalogEntry(CatalogEntryIn):
    is_default: bool = False
    already_added: bool = False


class ApplyModels(BaseModel):
    models: list[CatalogEntryIn] = Field(min_length=1)
    default_model_id: str

    @model_validator(mode="after")
    def _default_is_selected(self) -> Self:
        if self.default_model_id not in {m.model_id for m in self.models}:
            raise ValueError("The default model must be one of the selected models")
        return self
