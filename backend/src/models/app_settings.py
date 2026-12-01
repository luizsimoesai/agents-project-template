from datetime import datetime

from sqlalchemy import CheckConstraint, SmallInteger, String, func
from sqlalchemy.orm import Mapped, mapped_column

from src.models.user import table_registry

ONBOARDING_STATUSES = ("pending", "in_progress", "skipped", "done")
ONBOARDING_STEPS = ("account", "providers", "models", "assistant", "summary")


@table_registry.mapped_as_dataclass
class AppSettings:
    """Singleton row (id = 1) with app-wide state, e.g. browser onboarding."""

    __tablename__ = "app_settings"
    __table_args__ = (CheckConstraint("id = 1", name="app_settings_singleton"),)

    onboarding_status: Mapped[str] = mapped_column(String, nullable=False)
    onboarding_step: Mapped[str] = mapped_column(String, nullable=False)
    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    updated_at: Mapped[datetime] = mapped_column(
        init=False, server_default=func.now(), onupdate=func.now()
    )
