"""merge news placement and document layout heads

Revision ID: f9a0b1c2d3e4
Revises: e7f8a9b0c1d2, y1z2a3b4c5d6
Create Date: 2026-11-30

"""

from collections.abc import Sequence

revision: str = "f9a0b1c2d3e4"
down_revision: str | Sequence[str] | None = ("e7f8a9b0c1d2", "y1z2a3b4c5d6")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
