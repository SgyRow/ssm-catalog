import logging
import uuid
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import and_, delete, desc, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core import orm
from papermerge.core import constants as core_constants
from papermerge.core.db import common as dbapi_common
from papermerge.core.db.common import get_ancestors, get_descendants
from papermerge.core.features.auth import scopes
from papermerge.core.features.groups.db import api as groups_dbapi
from papermerge.core.features.handbook.db import orm as hb_orm
from papermerge.core.features.portal.constants import (
    PORTAL_GROUP_NAME,
    PORTAL_ROOT_FOLDER_TITLE,
    PORTAL_SETTINGS_ROW_ID,
)
from papermerge.core.features.portal.db import orm as portal_orm
from papermerge.core.features.users.schema import user_display_name

logger = logging.getLogger(__name__)

MAX_PORTAL_NEWS_ATTACHMENTS = 30


def _author_label(
    username: str | None, first_name: str | None, last_name: str | None
) -> str:
    if not username:
        return ""
    return user_display_name(first_name, last_name, username)


async def _author_label_by_id(db_session: AsyncSession, user_id: UUID | None) -> str:
    if user_id is None:
        return ""
    row = (
        await db_session.execute(
            select(orm.User.username, orm.User.first_name, orm.User.last_name).where(
                orm.User.id == user_id
            )
        )
    ).one_or_none()
    if row is None:
        return ""
    return _author_label(row[0], row[1], row[2])


async def get_portal_settings_row(
    db_session: AsyncSession,
) -> portal_orm.PortalSettings | None:
    stmt = select(portal_orm.PortalSettings).where(
        portal_orm.PortalSettings.id == PORTAL_SETTINGS_ROW_ID
    )
    return (await db_session.scalars(stmt)).one_or_none()


async def get_portal_root_id(db_session: AsyncSession) -> UUID | None:
    row = await get_portal_settings_row(db_session)
    if row is None:
        return None
    return row.portal_root_node_id


async def get_portal_group_id(db_session: AsyncSession) -> UUID | None:
    row = await get_portal_settings_row(db_session)
    if row is None:
        return None
    return row.portal_group_id


async def is_node_under_portal_root(
    db_session: AsyncSession, node_id: UUID, root_id: UUID | None
) -> bool:
    if root_id is None:
        return False
    chain = await get_ancestors(db_session, node_id, include_self=True)
    ids = {row[0] for row in chain}
    return root_id in ids


async def get_portal_subtree_node_ids(
    db_session: AsyncSession, root_id: UUID | None
) -> set[UUID]:
    if root_id is None:
        return set()
    rows = await get_descendants(db_session, [root_id], include_selfs=True)
    return {r[0] for r in rows}


async def ensure_portal_bootstrap(
    db_session: AsyncSession,
) -> tuple[UUID | None, UUID | None, str | None]:
    """Create portal group + root folder + settings row if missing. Idempotent."""
    row = await get_portal_settings_row(db_session)
    if row and row.portal_root_node_id:
        group_id = row.portal_group_id
        if group_id is None:
            group_id = await db_session.scalar(
                select(orm.Node.group_id).where(orm.Node.id == row.portal_root_node_id)
            )
            if group_id is not None:
                row.portal_group_id = group_id
        await db_session.commit()
        return row.portal_root_node_id, row.portal_group_id or group_id, None

    group = await groups_dbapi.create_group(
        db_session,
        PORTAL_GROUP_NAME,
        with_special_folders=False,
        exists_ok=True,
    )
    group_uuid = group.id

    root_id = uuid.uuid4()
    root_folder = orm.Folder(
        id=root_id,
        title=PORTAL_ROOT_FOLDER_TITLE,
        ctype=core_constants.CTYPE_FOLDER,
        group_id=group_uuid,
        user_id=None,
        parent_id=None,
        lang="xxx",
    )
    db_session.add(root_folder)

    if row is None:
        db_session.add(
            portal_orm.PortalSettings(
                id=PORTAL_SETTINGS_ROW_ID,
                portal_root_node_id=root_id,
                portal_group_id=group_uuid,
            )
        )
    else:
        row.portal_root_node_id = root_id
        row.portal_group_id = group_uuid

    await db_session.commit()
    logger.info(
        "Portal bootstrap: root_folder_id=%s group_id=%s", root_id, group_uuid
    )
    return root_id, group_uuid, None


async def validate_portal_news_attachment_nodes(
    db_session: AsyncSession,
    user_id: UUID,
    node_ids: list[UUID],
) -> list[UUID]:
    """Return ordered unique node ids, or raise ValueError with a machine reason."""
    if len(node_ids) > MAX_PORTAL_NEWS_ATTACHMENTS:
        raise ValueError("too_many_attachments")
    root_id = await get_portal_root_id(db_session)
    if root_id is None:
        raise ValueError("portal_not_configured")
    subtree = await get_portal_subtree_node_ids(db_session, root_id)
    seen: set[UUID] = set()
    ordered: list[UUID] = []
    for nid in node_ids:
        if nid in seen:
            continue
        seen.add(nid)
        ordered.append(nid)
    for nid in ordered:
        if nid not in subtree:
            raise ValueError("attachment_not_in_portal")
        node = await db_session.scalar(select(orm.Node).where(orm.Node.id == nid))
        if node is None:
            raise ValueError("attachment_node_missing")
        if node.ctype != core_constants.CTYPE_DOCUMENT:
            raise ValueError("attachment_not_document")
        await dbapi_common.require_node_perm(
            db_session,
            node_id=nid,
            codename=scopes.NODE_VIEW,
            user_id=user_id,
        )
    return ordered


def _dedupe_attachment_refs(
    refs: list[tuple[str, UUID]],
) -> list[tuple[str, UUID]]:
    seen: set[tuple[str, UUID]] = set()
    ordered: list[tuple[str, UUID]] = []
    for kind, ref_id in refs:
        key = (kind, ref_id)
        if key in seen:
            continue
        seen.add(key)
        ordered.append(key)
    return ordered


async def validate_portal_news_attachment_refs(
    db_session: AsyncSession,
    user_id: UUID,
    refs: list[tuple[str, UUID]],
) -> list[tuple[str, UUID]]:
    """Ordered unique ``(kind, id)`` pairs.

    ``kind`` is ``node`` (catalog document) or ``handbook`` (article or file).
    """
    if len(refs) > MAX_PORTAL_NEWS_ATTACHMENTS:
        raise ValueError("too_many_attachments")
    ordered = _dedupe_attachment_refs(refs)
    node_ids = [ref_id for kind, ref_id in ordered if kind == "node"]
    if node_ids:
        await validate_portal_news_attachment_nodes(db_session, user_id, node_ids)
    handbook_ids = [ref_id for kind, ref_id in ordered if kind == "handbook"]
    if handbook_ids:
        found = set(
            (
                await db_session.scalars(
                    select(hb_orm.HandbookArticle.id).where(
                        hb_orm.HandbookArticle.id.in_(handbook_ids)
                    )
                )
            ).all()
        )
        for article_id in handbook_ids:
            if article_id not in found:
                raise ValueError("handbook_attachment_missing")
    return ordered


async def _attachments_by_news_ids(
    db_session: AsyncSession, news_ids: list[UUID]
) -> dict[UUID, list[dict]]:
    if not news_ids:
        return {}
    node_stmt = (
        select(
            portal_orm.PortalNewsAttachment.news_id,
            portal_orm.PortalNewsAttachment.node_id,
            portal_orm.PortalNewsAttachment.sort_order,
            orm.Node.title,
            orm.Node.ctype,
        )
        .join(orm.Node, orm.Node.id == portal_orm.PortalNewsAttachment.node_id)
        .where(portal_orm.PortalNewsAttachment.news_id.in_(news_ids))
    )
    handbook_stmt = (
        select(
            portal_orm.PortalNewsHandbookAttachment.news_id,
            portal_orm.PortalNewsHandbookAttachment.article_id,
            portal_orm.PortalNewsHandbookAttachment.sort_order,
            hb_orm.HandbookArticle.title,
            hb_orm.HandbookArticle.kind,
        )
        .join(
            hb_orm.HandbookArticle,
            hb_orm.HandbookArticle.id
            == portal_orm.PortalNewsHandbookAttachment.article_id,
        )
        .where(portal_orm.PortalNewsHandbookAttachment.news_id.in_(news_ids))
    )
    pending: dict[UUID, list[tuple[int, dict]]] = {nid: [] for nid in news_ids}
    for row in (await db_session.execute(node_stmt)).all():
        news_id, node_id, sort_order, title, ctype = row
        pending[news_id].append(
            (
                sort_order,
                {
                    "node_id": node_id,
                    "handbook_article_id": None,
                    "title": title,
                    "ctype": ctype,
                },
            )
        )
    for row in (await db_session.execute(handbook_stmt)).all():
        news_id, article_id, sort_order, title, kind = row
        pending[news_id].append(
            (
                sort_order,
                {
                    "node_id": None,
                    "handbook_article_id": article_id,
                    "title": title,
                    "ctype": kind,
                },
            )
        )
    return {
        news_id: [item for _order, item in sorted(rows, key=lambda pair: pair[0])]
        for news_id, rows in pending.items()
    }


async def _replace_news_attachments(
    db_session: AsyncSession,
    news_id: UUID,
    node_ids: list[UUID],
) -> None:
    await db_session.execute(
        delete(portal_orm.PortalNewsAttachment).where(
            portal_orm.PortalNewsAttachment.news_id == news_id
        )
    )
    for i, nid in enumerate(node_ids):
        db_session.add(
            portal_orm.PortalNewsAttachment(
                news_id=news_id, node_id=nid, sort_order=i
            )
        )


async def _replace_news_attachment_refs(
    db_session: AsyncSession,
    news_id: UUID,
    refs: list[tuple[str, UUID]],
) -> None:
    """Replace catalog and handbook attachments, keeping the given order."""
    await db_session.execute(
        delete(portal_orm.PortalNewsAttachment).where(
            portal_orm.PortalNewsAttachment.news_id == news_id
        )
    )
    await db_session.execute(
        delete(portal_orm.PortalNewsHandbookAttachment).where(
            portal_orm.PortalNewsHandbookAttachment.news_id == news_id
        )
    )
    for i, (kind, ref_id) in enumerate(refs):
        if kind == "handbook":
            db_session.add(
                portal_orm.PortalNewsHandbookAttachment(
                    news_id=news_id, article_id=ref_id, sort_order=i
                )
            )
        else:
            db_session.add(
                portal_orm.PortalNewsAttachment(
                    news_id=news_id, node_id=ref_id, sort_order=i
                )
            )


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def is_news_archived(expires_at: datetime | None, *, now: datetime | None = None) -> bool:
    """A post is archived once its placement deadline has passed."""
    if expires_at is None:
        return False
    moment = now or datetime.now(timezone.utc)
    return _as_utc(expires_at) <= moment


def _section_filter(section: str):
    """active = still on the live feed; archive = deadline has passed."""
    deadline = portal_orm.PortalNews.expires_at
    if section == "archive":
        return and_(deadline.is_not(None), deadline <= func.now())
    if section == "active":
        return or_(deadline.is_(None), deadline > func.now())
    return None


def _news_dict(
    news: portal_orm.PortalNews,
    *,
    author_username: str,
    attachments: list,
    pinned_by_me: bool = False,
) -> dict:
    return {
        "id": news.id,
        "title": news.title,
        "body": news.body,
        "category": news.category,
        "is_pinned": bool(news.is_pinned),
        "pinned_by_me": pinned_by_me,
        "is_archived": is_news_archived(news.expires_at),
        "expires_at": news.expires_at,
        "created_at": news.created_at,
        "updated_at": news.updated_at,
        "author_id": news.author_id,
        "author_username": author_username,
        "attachments": attachments,
    }


def _pin_join(user_id: UUID):
    return and_(
        portal_orm.PortalNewsUserPin.news_id == portal_orm.PortalNews.id,
        portal_orm.PortalNewsUserPin.user_id == user_id,
    )


async def list_portal_news_categories(
    db_session: AsyncSession,
    *,
    section: str = "active",
    user_id: UUID | None = None,
) -> list[str]:
    filters = [
        portal_orm.PortalNews.category.isnot(None),
        portal_orm.PortalNews.category != "",
    ]
    section_filter = _section_filter(section)
    if section_filter is not None:
        filters.append(section_filter)
    stmt = select(portal_orm.PortalNews.category).distinct()
    if section == "pinned":
        if user_id is None:
            return []
        stmt = stmt.join(
            portal_orm.PortalNewsUserPin, _pin_join(user_id)
        )
    stmt = stmt.where(*filters).order_by(portal_orm.PortalNews.category)
    return [row[0] for row in (await db_session.execute(stmt)).all() if row[0]]


async def list_portal_news(
    db_session: AsyncSession,
    *,
    page: int,
    page_size: int,
    category: str | None = None,
    section: str = "active",
    user_id: UUID | None = None,
    prefer_user_pins: bool = False,
) -> tuple[list[dict], int]:
    """Paginated portal news.

    ``section`` is ``active`` (still on the homepage), ``archive`` (deadline
    passed) or ``pinned`` (the viewer's private pins, including archived
    posts). Editorial pins stay global; personal pins never leak to other
    users.
    """
    filters = []
    if category:
        filters.append(portal_orm.PortalNews.category == category)
    section_filter = _section_filter(section)
    if section_filter is not None:
        filters.append(section_filter)

    pin = portal_orm.PortalNewsUserPin
    count_stmt = select(func.count()).select_from(portal_orm.PortalNews)
    if section == "pinned" and user_id is not None:
        count_stmt = count_stmt.join(pin, _pin_join(user_id))
    elif section == "pinned":
        return [], 0
    if filters:
        count_stmt = count_stmt.where(*filters)
    total = int((await db_session.scalar(count_stmt)) or 0)
    offset = (page - 1) * page_size

    personal_first = bool(user_id) and prefer_user_pins and section != "pinned"
    pin_column = pin.user_id if user_id is not None else literal(None)
    stmt = select(
        portal_orm.PortalNews,
        orm.User.username,
        orm.User.first_name,
        orm.User.last_name,
        pin_column,
    ).outerjoin(orm.User, orm.User.id == portal_orm.PortalNews.author_id)
    if user_id is not None and section == "pinned":
        stmt = stmt.join(pin, _pin_join(user_id))
    elif user_id is not None:
        stmt = stmt.outerjoin(pin, _pin_join(user_id))

    if section == "pinned":
        order = [pin.created_at.desc(), portal_orm.PortalNews.created_at.desc()]
    elif personal_first:
        order = [
            desc(pin.user_id.is_not(None)),
            desc(portal_orm.PortalNews.is_pinned),
            portal_orm.PortalNews.created_at.desc(),
        ]
    else:
        order = [
            desc(portal_orm.PortalNews.is_pinned),
            portal_orm.PortalNews.created_at.desc(),
        ]
    stmt = stmt.order_by(*order).offset(offset).limit(page_size)
    if filters:
        stmt = stmt.where(*filters)
    rows = (await db_session.execute(stmt)).all()
    news_ids = [news.id for news, _username, _first, _last, _pin_user in rows]
    att_map = await _attachments_by_news_ids(db_session, news_ids)
    out: list[dict] = []
    for news, username, first_name, last_name, pin_user in rows:
        out.append(
            _news_dict(
                news,
                author_username=_author_label(username, first_name, last_name),
                attachments=att_map.get(news.id, []),
                pinned_by_me=pin_user is not None,
            )
        )
    return out, total


async def create_portal_news(
    db_session: AsyncSession,
    *,
    user_id: UUID,
    title: str,
    body: str,
    attachment_node_ids: list[UUID],
    category: str | None = None,
    is_pinned: bool = False,
    expires_at: datetime | None = None,
    attachment_refs: list[tuple[str, UUID]] | None = None,
) -> dict:
    row = portal_orm.PortalNews(
        title=title,
        body=body,
        author_id=user_id,
        category=category,
        is_pinned=is_pinned,
        expires_at=_as_utc(expires_at) if expires_at is not None else None,
    )
    db_session.add(row)
    await db_session.flush()
    if attachment_refs is not None:
        await _replace_news_attachment_refs(db_session, row.id, attachment_refs)
    else:
        await _replace_news_attachments(db_session, row.id, attachment_node_ids)
    await db_session.flush()
    att_map = await _attachments_by_news_ids(db_session, [row.id])
    return _news_dict(
        row,
        author_username=await _author_label_by_id(db_session, user_id),
        attachments=att_map.get(row.id, []),
    )


async def update_portal_news(
    db_session: AsyncSession,
    *,
    news_id: UUID,
    title: str | None,
    body: str | None,
    attachment_node_ids: list[UUID] | None,
    replace_attachments: bool,
    attachment_refs: list[tuple[str, UUID]] | None = None,
    category: str | None = None,
    update_category: bool = False,
    is_pinned: bool | None = None,
    expires_at: datetime | None = None,
    update_expires_at: bool = False,
    viewer_id: UUID | None = None,
) -> dict | None:
    stmt = select(portal_orm.PortalNews).where(portal_orm.PortalNews.id == news_id)
    row = (await db_session.scalars(stmt)).one_or_none()
    if row is None:
        return None
    if title is not None:
        row.title = title
    if body is not None:
        row.body = body
    if update_category:
        row.category = category.strip() if category else None
    if is_pinned is not None:
        row.is_pinned = is_pinned
    if update_expires_at:
        row.expires_at = _as_utc(expires_at) if expires_at is not None else None
    if attachment_refs is not None:
        await _replace_news_attachment_refs(db_session, news_id, attachment_refs)
    elif replace_attachments and attachment_node_ids is not None:
        await _replace_news_attachments(db_session, news_id, attachment_node_ids)
    await db_session.flush()
    # `updated_at` has onupdate=func.now() and is expired on flush; reload it
    # explicitly — a lazy refresh here would raise MissingGreenlet.
    await db_session.refresh(row)
    att_map = await _attachments_by_news_ids(db_session, [row.id])
    return _news_dict(
        row,
        author_username=await _author_label_by_id(db_session, row.author_id),
        attachments=att_map.get(row.id, []),
        pinned_by_me=await _is_pinned_by(db_session, row.id, viewer_id),
    )


async def _is_pinned_by(
    db_session: AsyncSession, news_id: UUID, user_id: UUID | None
) -> bool:
    if user_id is None:
        return False
    stmt = select(portal_orm.PortalNewsUserPin.user_id).where(
        portal_orm.PortalNewsUserPin.news_id == news_id,
        portal_orm.PortalNewsUserPin.user_id == user_id,
    )
    return (await db_session.scalar(stmt)) is not None


async def set_portal_news_user_pin(
    db_session: AsyncSession,
    *,
    news_id: UUID,
    user_id: UUID,
    pinned: bool,
) -> dict | None:
    """Pin or unpin a post for one user. Other users are unaffected."""
    stmt = select(portal_orm.PortalNews).where(portal_orm.PortalNews.id == news_id)
    row = (await db_session.scalars(stmt)).one_or_none()
    if row is None:
        return None
    existing = (
        await db_session.scalars(
            select(portal_orm.PortalNewsUserPin).where(
                portal_orm.PortalNewsUserPin.news_id == news_id,
                portal_orm.PortalNewsUserPin.user_id == user_id,
            )
        )
    ).one_or_none()
    if pinned and existing is None:
        db_session.add(
            portal_orm.PortalNewsUserPin(news_id=news_id, user_id=user_id)
        )
    elif not pinned and existing is not None:
        await db_session.delete(existing)
    await db_session.flush()
    await db_session.refresh(row)
    att_map = await _attachments_by_news_ids(db_session, [row.id])
    return _news_dict(
        row,
        author_username=await _author_label_by_id(db_session, row.author_id),
        attachments=att_map.get(row.id, []),
        pinned_by_me=pinned,
    )


async def delete_portal_news(db_session: AsyncSession, news_id: UUID) -> bool:
    stmt = select(portal_orm.PortalNews).where(portal_orm.PortalNews.id == news_id)
    row = (await db_session.scalars(stmt)).one_or_none()
    if row is None:
        return False
    await db_session.delete(row)
    return True


async def list_news_for_document(
    db_session: AsyncSession, document_id: UUID
) -> list[dict]:
    """News posts that attach this document, newest first."""
    stmt = (
        select(portal_orm.PortalNews)
        .join(
            portal_orm.PortalNewsAttachment,
            portal_orm.PortalNewsAttachment.news_id == portal_orm.PortalNews.id,
        )
        .where(portal_orm.PortalNewsAttachment.node_id == document_id)
        .order_by(desc(portal_orm.PortalNews.created_at))
    )
    rows = (await db_session.scalars(stmt)).all()
    return [
        {
            "id": row.id,
            "title": row.title,
            "category": row.category,
            "is_archived": is_news_archived(row.expires_at),
        }
        for row in rows
    ]
