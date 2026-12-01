"""add provider_credentials

Revision ID: d1a7c3e9f2b4
Revises: c4f7d2a8e1b3
Create Date: 2026-12-01 12:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = 'd1a7c3e9f2b4'
down_revision: Union[str, Sequence[str], None] = 'c4f7d2a8e1b3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Provider credentials configured in the browser (API keys encrypted)."""
    op.create_table(
        'provider_credentials',
        sa.Column('provider', sa.String(), nullable=False),
        sa.Column('encrypted_api_key', sa.LargeBinary(), nullable=True),
        sa.Column('key_last4', sa.String(), nullable=True),
        sa.Column('base_url', sa.String(), nullable=True),
        sa.Column('revision', sa.Integer(), server_default='1', nullable=False),
        sa.Column('updated_by', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            'updated_at',
            sa.DateTime(),
            server_default=sa.text('now()'),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(['updated_by'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('provider'),
    )


def downgrade() -> None:
    op.drop_table('provider_credentials')
