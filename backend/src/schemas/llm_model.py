import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, computed_field

from src.schemas.model_retirement import ModelRetirement
from src.services.model_retirement import find_retirement


class ModelCreate(BaseModel):
    display_name: str
    model_id: str
    provider: str
    description: str | None = None
    base_url: str | None = None
    is_active: bool = True
    is_default: bool = False


class ModelRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    display_name: str
    model_id: str
    provider: str
    description: str | None
    base_url: str | None
    is_active: bool
    is_default: bool
    created_at: datetime
    updated_at: datetime

    @computed_field  # type: ignore[prop-decorator]
    @property
    def retirement(self) -> ModelRetirement | None:
        """The provider's announced shutdown. None when the model is served
        from a custom base_url, which has its own schedule."""
        return None if self.base_url else find_retirement(self.model_id)


class ModelUpdate(BaseModel):
    display_name: str | None = None
    description: str | None = None
    base_url: str | None = None
    is_active: bool | None = None
    is_default: bool | None = None
