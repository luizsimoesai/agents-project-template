"""add context_window to llm_models

Revision ID: f6c3a9b7d2e5
Revises: e5b2f8a1c6d3
Create Date: 2026-12-15 20:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'f6c3a9b7d2e5'
down_revision: Union[str, Sequence[str], None] = 'e5b2f8a1c6d3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """NULL means "not set": the window LangChain reports, or the default."""
    op.add_column('llm_models', sa.Column('context_window', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('llm_models', 'context_window')
