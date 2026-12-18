"""Stand materials live outside measures, under one portal section.

Layout under the portal root:

- "Оформление стендов"
  - "<measure title>"
    - files that used to sit in the measure's "На стенды" folder

A measure folder is created only when that measure already has one, or
when legacy stand files need a place to land. Measures with no stand
files do not get an empty folder.

``ensure_stand_layout`` is idempotent and runs on every container start.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core.db.common import get_descendants
from papermerge.core.features.msp import folder_template
from papermerge.core.features.msp.db import orm as msp_orm
from papermerge.core.features.nodes.db import orm as nodes_orm
from papermerge.core.features.nodes.db.node_titles import (
    find_folder_id_by_title,
    next_sort_index,
)
from papermerge.core.features.portal.db import api as portal_dbapi

logger = logging.getLogger(__name__)


@dataclass
class StandLayoutStats:
    section_id: str | None = None
    measures: int = 0
    moved: int = 0
    sources_removed: int = 0
    skipped: str | None = None


def _is_info_folder(title: str) -> bool:
    folded = (title or "").casefold().replace("ё", "е")
    if folded == folder_template.INFORMATION_FOLDER.casefold():
        return True
    return folded.startswith("3.")


def _is_stand_folder(title: str) -> bool:
    folded = (title or "").casefold().replace("ё", "е")
    return "стенд" in folded


async def _child_folders(
    db_session: AsyncSession, parent_id: UUID
) -> list[nodes_orm.Node]:
    stmt = select(nodes_orm.Node).where(
        nodes_orm.Node.parent_id == parent_id,
        nodes_orm.Node.ctype == "folder",
        nodes_orm.Node.deleted_at.is_(None),
    )
    return list((await db_session.scalars(stmt)).all())


async def _active_titles(
    db_session: AsyncSession, parent_id: UUID, *, exclude: UUID | None = None
) -> set[str]:
    stmt = select(nodes_orm.Node.id, nodes_orm.Node.title).where(
        nodes_orm.Node.parent_id == parent_id,
        nodes_orm.Node.deleted_at.is_(None),
    )
    rows = (await db_session.execute(stmt)).all()
    return {title for node_id, title in rows if node_id != exclude}


def _unused_title(desired: str, taken: set[str]) -> str:
    if desired not in taken:
        return desired
    n = 2
    while f"{desired} ({n})" in taken:
        n += 1
        if n > 50:
            return f"{desired} ({uuid.uuid4().hex[:8]})"
    return f"{desired} ({n})"


async def _assign_title(
    db_session: AsyncSession, node_id: UUID, desired: str
) -> None:
    node = await db_session.get(nodes_orm.Node, node_id)
    if node is None or node.parent_id is None or not desired.strip():
        return
    if node.title == desired:
        return
    taken = await _active_titles(db_session, node.parent_id, exclude=node_id)
    final = _unused_title(desired.strip(), taken)
    if node.title != final:
        node.title = final


async def _ensure_section(
    db_session: AsyncSession,
) -> tuple[UUID | None, UUID | None, str | None]:
    root_id = await portal_dbapi.get_portal_root_id(db_session)
    group_id = await portal_dbapi.get_portal_group_id(db_session)
    if root_id is None:
        return None, None, "portal_not_configured"
    if group_id is None:
        group_id = (
            await db_session.execute(
                select(nodes_orm.Node.group_id).where(nodes_orm.Node.id == root_id)
            )
        ).scalar_one_or_none()
    if group_id is None:
        return None, None, "portal_not_configured"

    section_id = await find_folder_id_by_title(
        db_session,
        parent_id=root_id,
        title=folder_template.STANDS_SECTION_FOLDER,
        user_id=None,
        group_id=group_id,
        trashed=False,
    )
    if section_id is None:
        section_id = uuid.uuid4()
        db_session.add(
            nodes_orm.Folder(
                id=section_id,
                user_id=None,
                group_id=group_id,
                title=folder_template.STANDS_SECTION_FOLDER,
                parent_id=root_id,
                ctype="folder",
                sort_index=await next_sort_index(db_session, root_id),
            )
        )
        await db_session.flush()
    await _publish_section_if_unset(db_session, section_id)
    return section_id, group_id, None


async def ensure_center_docs_section(
    db_session: AsyncSession,
) -> tuple[UUID | None, str | None]:
    """Ensure the empty «Документы центра» section exists at the portal root.

    Idempotent: creates the folder (and publishes its visibility) only when
    missing. Does not commit — the caller owns the transaction.
    """
    root_id = await portal_dbapi.get_portal_root_id(db_session)
    group_id = await portal_dbapi.get_portal_group_id(db_session)
    if root_id is None:
        return None, "portal_not_configured"
    if group_id is None:
        group_id = (
            await db_session.execute(
                select(nodes_orm.Node.group_id).where(nodes_orm.Node.id == root_id)
            )
        ).scalar_one_or_none()
    if group_id is None:
        return None, "portal_not_configured"

    section_id = await find_folder_id_by_title(
        db_session,
        parent_id=root_id,
        title=folder_template.CENTER_DOCS_SECTION_FOLDER,
        user_id=None,
        group_id=group_id,
        trashed=False,
    )
    if section_id is None:
        section_id = uuid.uuid4()
        db_session.add(
            nodes_orm.Folder(
                id=section_id,
                user_id=None,
                group_id=group_id,
                title=folder_template.CENTER_DOCS_SECTION_FOLDER,
                parent_id=root_id,
                ctype="folder",
                sort_index=await next_sort_index(db_session, root_id),
            )
        )
        await db_session.flush()
    await _publish_section_if_unset(db_session, section_id)
    return section_id, None


async def _publish_section_if_unset(db_session: AsyncSession, section_id: UUID) -> None:
    """A new section has no visibility row, which means private.

    Portal root access does not inherit to children, so employees with
    portal view never see the navbar entry. Match the other catalog
    sections and publish it until an admin sets access explicitly.
    """
    from papermerge.core.features.nodes.db.visibility_orm import (
        NodeAccessLevel,
        NodeVisibility,
    )

    existing = await db_session.get(NodeVisibility, section_id)
    if existing is not None:
        return
    db_session.add(
        NodeVisibility(node_id=section_id, access_level=NodeAccessLevel.public)
    )
    await db_session.flush()


async def _ensure_measure_folder(
    db_session: AsyncSession,
    msp: msp_orm.Msp,
    title: str,
    section_id: UUID,
    group_id: UUID,
) -> UUID:
    linked = msp.stand_folder_id
    if linked is not None and linked != msp.node_id and linked != section_id:
        node = await db_session.get(nodes_orm.Node, linked)
        if node is not None and node.deleted_at is None and node.ctype == "folder":
            if node.parent_id != section_id:
                node.parent_id = section_id
            return node.id

    existing = await find_folder_id_by_title(
        db_session,
        parent_id=section_id,
        title=title,
        user_id=None,
        group_id=group_id,
        trashed=False,
    )
    if existing is not None and existing != msp.node_id:
        other_owner = (
            await db_session.execute(
                select(msp_orm.Msp.id).where(
                    msp_orm.Msp.stand_folder_id == existing,
                    msp_orm.Msp.id != msp.id,
                )
            )
        ).scalar_one_or_none()
        if other_owner is None:
            msp.stand_folder_id = existing
            return existing

    taken = await _active_titles(db_session, section_id)
    folder_title = _unused_title(title, taken)
    folder_id = uuid.uuid4()
    db_session.add(
        nodes_orm.Folder(
            id=folder_id,
            user_id=None,
            group_id=group_id,
            title=folder_title,
            parent_id=section_id,
            ctype="folder",
            sort_index=await next_sort_index(db_session, section_id),
        )
    )
    await db_session.flush()
    msp.stand_folder_id = folder_id
    return folder_id


async def _stand_sources(
    db_session: AsyncSession, measure_node_id: UUID
) -> list[UUID]:
    sources: list[UUID] = []
    for folder in await _child_folders(db_session, measure_node_id):
        if not _is_info_folder(folder.title):
            continue
        for child in await _child_folders(db_session, folder.id):
            if _is_stand_folder(child.title):
                sources.append(child.id)
    return sources


async def _move_children(
    db_session: AsyncSession, source_id: UUID, target_id: UUID
) -> int:
    children = list(
        (
            await db_session.scalars(
                select(nodes_orm.Node)
                .where(
                    nodes_orm.Node.parent_id == source_id,
                    nodes_orm.Node.deleted_at.is_(None),
                )
                .order_by(nodes_orm.Node.sort_index, nodes_orm.Node.title)
            )
        ).all()
    )
    if not children:
        return 0

    target = await db_session.get(nodes_orm.Node, target_id)
    if target is None:
        return 0

    taken_target = await _active_titles(db_session, target_id)
    taken_source = await _active_titles(db_session, source_id)
    for child in children:
        taken_source.discard(child.title)
        candidate = child.title
        n = 2
        while candidate in taken_target or candidate in taken_source:
            candidate = f"{child.title} ({n})"
            n += 1
        if candidate != child.title:
            child.title = candidate
        taken_target.add(candidate)
        taken_source.add(candidate)
    await db_session.flush()

    ids = [child.id for child in children]
    descendant_ids = [node_id for node_id, _ in await get_descendants(db_session, ids)]
    base = await next_sort_index(db_session, target_id, exclude_ids=ids)
    for offset, child_id in enumerate(ids):
        await db_session.execute(
            update(nodes_orm.Node)
            .where(nodes_orm.Node.id == child_id)
            .values(parent_id=target_id, sort_index=base + offset)
        )
    await db_session.execute(
        update(nodes_orm.Node)
        .where(nodes_orm.Node.id.in_(descendant_ids))
        .values(user_id=target.user_id, group_id=target.group_id)
    )
    await db_session.flush()
    return len(ids)


async def _live_child_count(db_session: AsyncSession, parent_id: UUID) -> int:
    return (
        await db_session.execute(
            select(func.count())
            .select_from(nodes_orm.Node)
            .where(
                nodes_orm.Node.parent_id == parent_id,
                nodes_orm.Node.deleted_at.is_(None),
            )
        )
    ).scalar_one()


async def _retire_source_if_empty(
    db_session: AsyncSession, source_id: UUID
) -> bool:
    if await _live_child_count(db_session, source_id):
        return False
    await db_session.execute(
        update(nodes_orm.Node)
        .where(nodes_orm.Node.id == source_id)
        .values(deleted_at=datetime.utcnow())
    )
    return True


async def relocate_measure_stands(
    db_session: AsyncSession, msp: msp_orm.Msp, title: str
) -> tuple[int, int]:
    """Ensure this measure's stand folder and pull legacy files into it.

    Does not commit. Returns ``(moved_nodes, retired_source_folders)``.
    """
    section_id, group_id, err = await _ensure_section(db_session)
    if err or section_id is None or group_id is None:
        return 0, 0

    desired = (title or "Мера").strip() or "Мера"
    sources = await _stand_sources(db_session, msp.node_id)
    pending = 0
    for source_id in sources:
        pending += await _live_child_count(db_session, source_id)

    linked = msp.stand_folder_id
    live_linked = False
    if linked is not None and linked != msp.node_id and linked != section_id:
        linked_node = await db_session.get(nodes_orm.Node, linked)
        live_linked = (
            linked_node is not None
            and linked_node.deleted_at is None
            and linked_node.ctype == "folder"
        )

    # Do not materialize an empty folder. Link an existing unowned one,
    # otherwise leave the measure out of the stand section.
    if not live_linked and pending == 0:
        existing = await find_folder_id_by_title(
            db_session,
            parent_id=section_id,
            title=desired,
            user_id=None,
            group_id=group_id,
            trashed=False,
        )
        reusable = False
        if existing is not None and existing != msp.node_id:
            other_owner = (
                await db_session.execute(
                    select(msp_orm.Msp.id).where(
                        msp_orm.Msp.stand_folder_id == existing,
                        msp_orm.Msp.id != msp.id,
                    )
                )
            ).scalar_one_or_none()
            reusable = other_owner is None
        if not reusable:
            return 0, 0

    folder_id = await _ensure_measure_folder(
        db_session, msp, desired, section_id, group_id
    )
    await _assign_title(db_session, folder_id, (title or "Мера").strip() or "Мера")

    moved = 0
    retired = 0
    for source_id in await _stand_sources(db_session, msp.node_id):
        if source_id == folder_id:
            continue
        moved += await _move_children(db_session, source_id, folder_id)
        if await _retire_source_if_empty(db_session, source_id):
            retired += 1
    return moved, retired


async def _folder_for_title(
    db_session: AsyncSession, section_id: UUID, group_id: UUID, title: str
) -> UUID:
    existing = await find_folder_id_by_title(
        db_session,
        parent_id=section_id,
        title=title,
        user_id=None,
        group_id=group_id,
        trashed=False,
    )
    if existing is not None:
        return existing
    taken = await _active_titles(db_session, section_id)
    folder_id = uuid.uuid4()
    db_session.add(
        nodes_orm.Folder(
            id=folder_id,
            user_id=None,
            group_id=group_id,
            title=_unused_title(title, taken),
            parent_id=section_id,
            ctype="folder",
            sort_index=await next_sort_index(db_session, section_id),
        )
    )
    await db_session.flush()
    return folder_id


async def _sweep_orphan_sources(
    db_session: AsyncSession, section_id: UUID, group_id: UUID
) -> tuple[int, int]:
    """Move stand folders that are not attached to a measure row."""
    rows = list(
        (
            await db_session.scalars(
                select(nodes_orm.Node).where(
                    nodes_orm.Node.ctype == "folder",
                    nodes_orm.Node.deleted_at.is_(None),
                    nodes_orm.Node.title.ilike("%стенд%"),
                )
            )
        ).all()
    )
    moved = 0
    retired = 0
    for node in rows:
        if node.id == section_id or node.parent_id == section_id:
            continue
        if not _is_stand_folder(node.title) or node.parent_id is None:
            continue
        parent = await db_session.get(nodes_orm.Node, node.parent_id)
        if (
            parent is None
            or parent.deleted_at is not None
            or not _is_info_folder(parent.title)
            or parent.parent_id is None
        ):
            continue
        measure = await db_session.get(nodes_orm.Node, parent.parent_id)
        if (
            measure is None
            or measure.deleted_at is not None
            or measure.id == section_id
        ):
            continue
        if await _live_child_count(db_session, node.id) == 0:
            if await _retire_source_if_empty(db_session, node.id):
                retired += 1
            continue
        title = (measure.title or "").strip() or "Мера"
        target_id = await _folder_for_title(
            db_session, section_id, group_id, title
        )
        if target_id == node.id:
            continue
        moved += await _move_children(db_session, node.id, target_id)
        if await _retire_source_if_empty(db_session, node.id):
            retired += 1
    return moved, retired


async def ensure_stand_layout(db_session: AsyncSession) -> StandLayoutStats:
    """Create the section and stand folders that have materials; move legacy files.

    Does not commit — the caller owns the transaction.
    """
    section_id, group_id, err = await _ensure_section(db_session)
    if err or section_id is None or group_id is None:
        return StandLayoutStats(skipped=err or "portal_not_configured")

    rows = (
        await db_session.execute(
            select(msp_orm.Msp, nodes_orm.Node.title)
            .join(nodes_orm.Node, nodes_orm.Node.id == msp_orm.Msp.node_id)
            .where(nodes_orm.Node.deleted_at.is_(None))
            .order_by(nodes_orm.Node.title)
        )
    ).all()

    stats = StandLayoutStats(section_id=str(section_id), measures=len(rows))
    for msp, title in rows:
        moved, retired = await relocate_measure_stands(db_session, msp, title or "")
        stats.moved += moved
        stats.sources_removed += retired
    extra_moved, extra_retired = await _sweep_orphan_sources(
        db_session, section_id, group_id
    )
    stats.moved += extra_moved
    stats.sources_removed += extra_retired
    logger.info(
        "Stand layout: section=%s measures=%s moved=%s retired=%s",
        section_id,
        stats.measures,
        stats.moved,
        stats.sources_removed,
    )
    return stats
