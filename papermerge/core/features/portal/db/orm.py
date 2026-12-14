import uuid
from datetime import datetime
from uuid import UUID

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from papermerge.core.db.base import Base

from papermerge.core.features.portal.constants import PORTAL_SETTINGS_ROW_ID


class PortalNews(Base):
    """Editorial news posts for the legal portal feed."""

    __tablename__ = "portal_news"

    id: Mapped[UUID] = mapped_column(primary_key=True, insert_default=uuid.uuid4)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    body: Mapped[str] = mapped_column(Text(), nullable=False, default="")
    category: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_pinned: Mapped[bool] = mapped_column(
        Boolean(), nullable=False, default=False, server_default="false"
    )
    author_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        insert_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        insert_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
    # NULL means the post stays on the live feed (legacy rows). A timestamp
    # in the past moves the post into the archive automatically.
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )


class PortalNewsUserPin(Base):
    """A viewer's private pin. Visible only in that user's feed."""

    __tablename__ = "portal_news_user_pins"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    news_id: Mapped[UUID] = mapped_column(
        ForeignKey("portal_news.id", ondelete="CASCADE"),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        insert_default=func.now(),
        nullable=False,
    )


class PortalNewsAttachment(Base):
    """Catalog document nodes linked to a portal news post."""

    __tablename__ = "portal_news_attachments"

    news_id: Mapped[UUID] = mapped_column(
        ForeignKey("portal_news.id", ondelete="CASCADE"),
        primary_key=True,
    )
    node_id: Mapped[UUID] = mapped_column(
        ForeignKey("nodes.id", ondelete="CASCADE"),
        primary_key=True,
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class PortalNewsHandbookAttachment(Base):
    """Handbook articles and file documents linked to a portal news post."""

    __tablename__ = "portal_news_handbook_attachments"

    news_id: Mapped[UUID] = mapped_column(
        ForeignKey("portal_news.id", ondelete="CASCADE"),
        primary_key=True,
    )
    article_id: Mapped[UUID] = mapped_column(
        ForeignKey("handbook_articles.id", ondelete="CASCADE"),
        primary_key=True,
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class PortalSettings(Base):
    """Single-row settings: root folder for the legal portal tree."""

    __tablename__ = "portal_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=PORTAL_SETTINGS_ROW_ID)
    portal_root_node_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("nodes.id", ondelete="SET NULL"),
        nullable=True,
    )
    portal_group_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("groups.id", ondelete="SET NULL"),
        nullable=True,
    )
