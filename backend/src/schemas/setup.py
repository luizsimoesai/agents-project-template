from typing import Literal

from pydantic import BaseModel, ConfigDict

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
