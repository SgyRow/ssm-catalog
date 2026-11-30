"""news placement deadline and per-user pins

Revision ID: e7f8a9b0c1d2
Revises: d6e7f8a9b0c1
Create Date: 2026-11-30

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e7f8a9b0c1d2"
down_revision: str | Sequence[str] | None = "d6e7f8a9b0c1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "portal_news",
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_portal_news_expires_at",
        "portal_news",
        ["expires_at"],
        unique=False,
    )
    op.create_table(
        "portal_news_user_pins",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("news_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["news_id"],
            ["portal_news.id"],
            name="portal_news_user_pins_news_id_fkey",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="portal_news_user_pins_user_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "user_id", "news_id", name="portal_news_user_pins_pkey"
        ),
    )


def downgrade() -> None:
    op.drop_table("portal_news_user_pins")
    op.drop_index("ix_portal_news_expires_at", table_name="portal_news")
    op.drop_column("portal_news", "expires_at")
