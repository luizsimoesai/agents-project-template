import datetime

from pydantic import BaseModel


class ModelRetirement(BaseModel):
    """A shutdown announced by the provider (seeds/model_retirements.yaml)."""

    date: datetime.date
    replacement: str
    source: str
    shut_down: bool


class RetiringModelUsage(BaseModel):
    """How many assistants still use a model with an announced shutdown."""

    model_id: str
    assistants: int
    retirement: ModelRetirement
