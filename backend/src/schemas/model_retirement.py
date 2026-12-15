import datetime

from pydantic import BaseModel


class ModelRetirement(BaseModel):
    """A shutdown announced by the provider (seeds/model_retirements.yaml)."""

    date: datetime.date
    replacement: str
    source: str
    shut_down: bool
