"""news posts can attach handbook articles and files

Revision ID: i2j3k4l5m6n7
Revises: h1i2j3k4l5m6
Create Date: 2026-12-14

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "i2j3k4l5m6n7"
down_revision: str | Sequence[str] | None = "h1i2j3k4l5m6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "portal_news_handbook_attachments",
        sa.Column("news_id", sa.Uuid(), nullable=False),
        sa.Column("article_id", sa.Uuid(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(
            ["news_id"],
            ["portal_news.id"],
            name="portal_news_handbook_attachments_news_id_fkey",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["article_id"],
            ["handbook_articles.id"],
            name="portal_news_handbook_attachments_article_id_fkey",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "news_id",
            "article_id",
            name="portal_news_handbook_attachments_pkey",
        ),
    )


def downgrade() -> None:
    op.drop_table("portal_news_handbook_attachments")
