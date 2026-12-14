import uuid
from datetime import datetime, timezone
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class PortalRootOut(BaseModel):
    """Portal root folder id and title for navigation."""

    id: UUID
    title: str
    model_config = ConfigDict(from_attributes=True)


class PortalNewsAttachmentOut(BaseModel):
    node_id: UUID | None = None
    handbook_article_id: UUID | None = None
    title: str
    ctype: str

    model_config = ConfigDict(from_attributes=True)


class PortalNewsAttachmentIn(BaseModel):
    """One news attachment: a catalog document or a handbook item."""

    node_id: UUID | None = None
    handbook_article_id: UUID | None = None

    @model_validator(mode="after")
    def exactly_one_target(self):
        if (self.node_id is None) == (self.handbook_article_id is None):
            raise ValueError(
                "exactly one of node_id or handbook_article_id is required"
            )
        return self


class PortalNewsOut(BaseModel):
    id: uuid.UUID
    title: str
    body: str
    category: str | None = None
    is_pinned: bool = False
    pinned_by_me: bool = False
    is_archived: bool = False
    expires_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    author_id: UUID | None = None
    author_username: str = ""
    attachments: list[PortalNewsAttachmentOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class PortalNewsCreateIn(BaseModel):
    title: str = Field(..., max_length=500)
    body: str = Field(default="", max_length=50000)
    category: str | None = Field(default=None, max_length=120)
    is_pinned: bool = False
    expires_at: datetime
    attachment_node_ids: list[UUID] = Field(default_factory=list, max_length=30)
    attachments: list[PortalNewsAttachmentIn] | None = Field(None, max_length=30)

    @field_validator("title")
    @classmethod
    def title_strip_non_empty(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("title must not be empty")
        return s

    @field_validator("category")
    @classmethod
    def category_strip(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip()
        return s or None

    @field_validator("expires_at")
    @classmethod
    def expires_in_the_future(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            v = v.replace(tzinfo=timezone.utc)
        if v <= datetime.now(timezone.utc):
            raise ValueError("expires_at must be in the future")
        return v


class PortalNewsUpdateIn(BaseModel):
    title: str | None = Field(None, max_length=500)
    body: str | None = Field(None, max_length=50000)
    category: str | None = Field(None, max_length=120)
    is_pinned: bool | None = None
    expires_at: datetime | None = None
    attachment_node_ids: list[UUID] | None = Field(None, max_length=30)
    attachments: list[PortalNewsAttachmentIn] | None = Field(None, max_length=30)

    @model_validator(mode="after")
    def at_least_one_field(self):
        if (
            self.title is None
            and self.body is None
            and self.category is None
            and self.is_pinned is None
            and self.expires_at is None
            and "expires_at" not in self.model_fields_set
            and self.attachment_node_ids is None
            and self.attachments is None
        ):
            raise ValueError(
                "at least one of title, body, category, is_pinned, "
                "expires_at, attachment_node_ids, attachments is required"
            )
        return self

    @field_validator("expires_at")
    @classmethod
    def expires_aware(cls, v: datetime | None) -> datetime | None:
        if v is None or v.tzinfo is not None:
            return v
        return v.replace(tzinfo=timezone.utc)

    @field_validator("title")
    @classmethod
    def title_strip_non_empty(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip()
        if not s:
            raise ValueError("title must not be empty")
        return s

    @field_validator("category")
    @classmethod
    def category_strip(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v.strip()


class PortalNewsPinIn(BaseModel):
    pinned: bool


class DocumentNewsRef(BaseModel):
    """A news post that attaches the document open in the viewer."""

    id: UUID
    title: str
    category: str | None = None
    is_archived: bool = False
