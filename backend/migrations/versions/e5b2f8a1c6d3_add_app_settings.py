"""add app_settings

Revision ID: e5b2f8a1c6d3
Revises: d1a7c3e9f2b4
Create Date: 2026-12-01 12:30:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = 'e5b2f8a1c6d3'
down_revision: Union[str, Sequence[str], None] = 'd1a7c3e9f2b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Singleton row holding the browser onboarding state.

    Installs that already have users are marked done so their admin is not
    sent back through the setup wizard.
    """
    op.create_table(
        'app_settings',
        sa.Column('id', sa.SmallInteger(), nullable=False),
        sa.Column('onboarding_status', sa.String(), nullable=False),
        sa.Column('onboarding_step', sa.String(), nullable=False),
        sa.Column(
            'updated_at',
            sa.DateTime(),
            server_default=sa.text('now()'),
            nullable=False,
        ),
        sa.CheckConstraint('id = 1', name='app_settings_singleton'),
        sa.CheckConstraint(
            "onboarding_status IN ('pending', 'in_progress', 'skipped', 'done')",
            name='app_settings_onboarding_status',
        ),
        sa.CheckConstraint(
            "onboarding_step IN ('account', 'providers', 'models', 'assistant', 'summary')",
            name='app_settings_onboarding_step',
        ),
        sa.PrimaryKeyConstraint('id'),
    )
    op.execute(
        """
        INSERT INTO app_settings (id, onboarding_status, onboarding_step)
        SELECT 1,
               CASE WHEN EXISTS (SELECT 1 FROM users) THEN 'done' ELSE 'pending' END,
               CASE WHEN EXISTS (SELECT 1 FROM users) THEN 'summary' ELSE 'account' END
        """
    )


def downgrade() -> None:
    op.drop_table('app_settings')
