"""document version layout blocks for native reading

Revision ID: y1z2a3b4c5d6
Revises: z2a3b4c5d6e7
Create Date: 2026-11-24

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "y1z2a3b4c5d6"
down_revision: str | Sequence[str] | None = "z2a3b4c5d6e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    existing = {
        column["name"]
        for column in sa.inspect(bind).get_columns("document_versions")
    }
    pending = [
        ("layout_status", sa.String(length=32)),
        ("layout_confidence", sa.String(length=16)),
        ("layout_source", sa.String(length=32)),
        ("layout_error", sa.Text()),
        ("layout_blocks", sa.JSON()),
    ]
    for name, type_ in pending:
        if name not in existing:
            op.add_column(
                "document_versions",
                sa.Column(name, type_, nullable=True),
            )


def downgrade() -> None:
    op.drop_column("document_versions", "layout_blocks")
    op.drop_column("document_versions", "layout_error")
    op.drop_column("document_versions", "layout_source")
    op.drop_column("document_versions", "layout_confidence")
    op.drop_column("document_versions", "layout_status")
