"""link each measure to its stand-materials folder

Revision ID: c5d6e7f8a9b0
Revises: z2a3b4c5d6e7
Create Date: 2026-11-27

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c5d6e7f8a9b0"
down_revision: str | Sequence[str] | None = "z2a3b4c5d6e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("msps", sa.Column("stand_folder_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "msps_stand_folder_id_fkey",
        "msps",
        "nodes",
        ["stand_folder_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("msps_stand_folder_id_fkey", "msps", type_="foreignkey")
    op.drop_column("msps", "stand_folder_id")
