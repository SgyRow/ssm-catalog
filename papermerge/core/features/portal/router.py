from typing import Annotated, Literal, Union
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, Security
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core import exceptions as exc
from papermerge.core import schema
from papermerge.core.db import common as dbapi_common
from papermerge.core.db.engine import get_db
from papermerge.core.features.auth import get_current_user, scopes
from papermerge.core.features.nodes.db import api as nodes_dbapi
from papermerge.core.features.nodes.db import orm as nodes_orm
from papermerge.core.features.portal import schema as portal_schema
from papermerge.core.features.portal.db import api as portal_dbapi
from papermerge.core.features.portal.policy import require_portal_view_if_under_portal
from papermerge.core.routers.params import CommonQueryParams
from papermerge.core.types import PaginatedResponse
from papermerge.core.features.library_ts.db import api as lib_ts_api
from papermerge.core.features.users.schema import user_display_name

router = APIRouter(prefix="/portal", tags=["portal"])


@router.get("/root", response_model=portal_schema.PortalRootOut)
async def get_portal_root(
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> portal_schema.PortalRootOut:
    """Return portal root folder metadata.

    """
    root_id = await portal_dbapi.get_portal_root_id(db_session)
    if root_id is None:
        raise exc.HTTP404NotFound()
    await require_portal_view_if_under_portal(db_session, user, root_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=root_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    folder = await nodes_dbapi.get_folder_by_id(db_session, root_id)
    await db_session.commit()
    return portal_schema.PortalRootOut.model_validate(folder)


@router.get(
    "/nodes/{parent_id}",
    response_model=PaginatedResponse[Union[schema.DocumentNode, schema.Folder]],
)
async def list_portal_children(
    parent_id: UUID,
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_VIEW])
    ],
    params: CommonQueryParams = Depends(),
    db_session: AsyncSession = Depends(get_db),
) -> PaginatedResponse[Union[schema.DocumentNode, schema.Folder]]:
    """Paginated direct children of a folder inside the portal tree.

    """
    root_id = await portal_dbapi.get_portal_root_id(db_session)
    if root_id is None:
        raise exc.HTTP404NotFound()
    if not await portal_dbapi.is_node_under_portal_root(
        db_session, parent_id, root_id
    ):
        raise exc.HTTP403Forbidden()
    await require_portal_view_if_under_portal(db_session, user, parent_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=parent_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    order_by = ["sort_index"]
    if params.order_by:
        order_by = [item.strip() for item in params.order_by.split(",")]

    nodes = await nodes_dbapi.get_paginated_nodes(
        db_session=db_session,
        parent_id=parent_id,
        user_id=user.id,
        page_size=params.page_size,
        page_number=params.page_number,
        order_by=order_by,
        filter=params.filter,
    )
    await db_session.commit()
    return nodes


@router.get("/feed/categories", response_model=list[str])
async def get_portal_feed_categories(
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
    section: Literal["active", "archive", "pinned"] = Query("active"),
) -> list[str]:
    """Distinct news categories in the requested feed section."""
    categories = await portal_dbapi.list_portal_news_categories(
        db_session, section=section, user_id=user.id
    )
    await db_session.commit()
    return categories


@router.get("/feed", response_model=PaginatedResponse[portal_schema.PortalNewsOut])
async def get_portal_feed(
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    category: str | None = Query(default=None, max_length=120),
    section: Literal["active", "archive", "pinned"] = Query("active"),
    order: Literal["default", "personal"] = Query("default"),
) -> PaginatedResponse[portal_schema.PortalNewsOut]:
    """News feed for the legal portal.

    ``active`` is what the homepage shows. ``archive`` is every post whose
    placement deadline has passed (visible to anyone who can read the feed).
    ``pinned`` is the caller's private pins, including archived posts.
    """
    cat = category.strip() if category else None
    rows, total = await portal_dbapi.list_portal_news(
        db_session,
        page=page,
        page_size=page_size,
        category=cat or None,
        section=section,
        user_id=user.id,
        prefer_user_pins=order == "personal",
    )
    await db_session.commit()
    num_pages = max(1, (total + page_size - 1) // page_size) if total else 1
    items = [portal_schema.PortalNewsOut(**r) for r in rows]
    return PaginatedResponse[portal_schema.PortalNewsOut](
        page_size=page_size,
        page_number=page,
        num_pages=num_pages,
        items=items,
    )


@router.get(
    "/feed/by-document/{document_id}",
    response_model=list[portal_schema.DocumentNewsRef],
)
async def list_news_for_document(
    document_id: UUID,
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> list[portal_schema.DocumentNewsRef]:
    """News posts that attach this document, so the viewer can open them."""
    doc = (
        await db_session.execute(
            select(nodes_orm.Node).where(
                nodes_orm.Node.id == document_id,
                nodes_orm.Node.ctype == "document",
                nodes_orm.Node.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()
    if doc is None:
        raise HTTPException(status_code=404, detail="Document not found")
    await dbapi_common.require_node_perm(
        db_session,
        node_id=document_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    rows = await portal_dbapi.list_news_for_document(db_session, document_id)
    await db_session.commit()
    return [portal_schema.DocumentNewsRef(**row) for row in rows]


def _news_attachment_refs(
    attachments: list[portal_schema.PortalNewsAttachmentIn] | None,
) -> list[tuple[str, UUID]] | None:
    if attachments is None:
        return None
    refs: list[tuple[str, UUID]] = []
    for item in attachments:
        if item.handbook_article_id is not None:
            refs.append(("handbook", item.handbook_article_id))
        elif item.node_id is not None:
            refs.append(("node", item.node_id))
    return refs


@router.post("/feed", response_model=portal_schema.PortalNewsOut)
async def create_portal_feed_item(
    payload: portal_schema.PortalNewsCreateIn,
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_MANAGE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> portal_schema.PortalNewsOut:
    """Publish a news item on the portal feed.

    """
    attachment_refs = _news_attachment_refs(payload.attachments)
    try:
        if attachment_refs is not None:
            validated_refs = await portal_dbapi.validate_portal_news_attachment_refs(
                db_session, user.id, attachment_refs
            )
            attachment_ids: list[UUID] = []
        else:
            validated_refs = None
            attachment_ids = await portal_dbapi.validate_portal_news_attachment_nodes(
                db_session, user.id, list(payload.attachment_node_ids)
            )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    row = await portal_dbapi.create_portal_news(
        db_session,
        user_id=user.id,
        title=payload.title,
        body=payload.body,
        attachment_node_ids=attachment_ids,
        category=payload.category,
        is_pinned=payload.is_pinned,
        expires_at=payload.expires_at,
        attachment_refs=validated_refs,
    )
    await lib_ts_api.add_audit(
        db_session,
        user_id=user.id,
        action="portal_feed_create",
        resource_type="portal_news",
        resource_id=row["id"],
        detail=payload.title[:2000],
    )
    await lib_ts_api.notify_users_portal_feed_published(
        db_session,
        news_id=row["id"],
        title=row["title"],
        author_id=user.id,
        author_username=user_display_name(
            user.first_name, user.last_name, user.username
        ),
    )
    await db_session.commit()
    return portal_schema.PortalNewsOut(**row)


@router.patch("/feed/{news_id}", response_model=portal_schema.PortalNewsOut)
async def update_portal_feed_item(
    news_id: UUID,
    payload: portal_schema.PortalNewsUpdateIn,
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_MANAGE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> portal_schema.PortalNewsOut:
    """Update a portal news item.

    """
    attachment_refs = _news_attachment_refs(payload.attachments)
    replace_attachments = (
        payload.attachment_node_ids is not None and attachment_refs is None
    )
    attachment_ids: list[UUID] | None = None
    validated_refs: list[tuple[str, UUID]] | None = None
    try:
        if attachment_refs is not None:
            validated_refs = await portal_dbapi.validate_portal_news_attachment_refs(
                db_session, user.id, attachment_refs
            )
        elif replace_attachments:
            attachment_ids = await portal_dbapi.validate_portal_news_attachment_nodes(
                db_session, user.id, list(payload.attachment_node_ids or [])
            )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    row = await portal_dbapi.update_portal_news(
        db_session,
        news_id=news_id,
        title=payload.title,
        body=payload.body,
        attachment_node_ids=attachment_ids,
        replace_attachments=replace_attachments,
        attachment_refs=validated_refs,
        category=payload.category,
        update_category="category" in payload.model_fields_set,
        is_pinned=payload.is_pinned,
        expires_at=payload.expires_at,
        update_expires_at="expires_at" in payload.model_fields_set,
        viewer_id=user.id,
    )
    if row is None:
        raise exc.HTTP404NotFound()
    await lib_ts_api.add_audit(
        db_session,
        user_id=user.id,
        action="portal_feed_update",
        resource_type="portal_news",
        resource_id=news_id,
    )
    await db_session.commit()
    return portal_schema.PortalNewsOut(**row)


@router.put("/feed/{news_id}/pin", response_model=portal_schema.PortalNewsOut)
async def set_portal_feed_pin(
    news_id: UUID,
    payload: portal_schema.PortalNewsPinIn,
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> portal_schema.PortalNewsOut:
    """Pin or unpin a news post for the current user only."""
    row = await portal_dbapi.set_portal_news_user_pin(
        db_session,
        news_id=news_id,
        user_id=user.id,
        pinned=payload.pinned,
    )
    if row is None:
        raise exc.HTTP404NotFound()
    await db_session.commit()
    return portal_schema.PortalNewsOut(**row)


@router.delete("/feed/{news_id}", status_code=204, response_class=Response)
async def delete_portal_feed_item(
    news_id: UUID,
    user: Annotated[
        schema.User, Security(get_current_user, scopes=[scopes.PORTAL_FEED_MANAGE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> Response:
    """Delete a portal news item.

    """
    _ = user
    ok = await portal_dbapi.delete_portal_news(db_session, news_id)
    if not ok:
        raise exc.HTTP404NotFound()
    await lib_ts_api.add_audit(
        db_session,
        user_id=user.id,
        action="portal_feed_delete",
        resource_type="portal_news",
        resource_id=news_id,
    )
    await db_session.commit()
    return Response(status_code=204)
