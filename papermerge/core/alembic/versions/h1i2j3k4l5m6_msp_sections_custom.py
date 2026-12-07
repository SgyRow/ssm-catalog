"""per-measure section list ownership

A measure can keep its own section order and its own added or removed
sections. ``sections_custom`` records that the stored rows are that list,
including sections that still have an empty body.

Revision ID: h1i2j3k4l5m6
Revises: g0h1i2j3k4l5
Create Date: 2026-12-07

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "h1i2j3k4l5m6"
down_revision: str | Sequence[str] | None = "g0h1i2j3k4l5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    columns = {col["name"] for col in sa.inspect(bind).get_columns("msps")}
    if "sections_custom" in columns:
        return
    op.add_column(
        "msps",
        sa.Column(
            "sections_custom",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )


def downgrade() -> None:
    op.drop_column("msps", "sections_custom")
