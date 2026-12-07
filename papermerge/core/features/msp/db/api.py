"""Database API for the МСП (Measures of Social Support) feature."""
from __future__ import annotations

import uuid
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from papermerge.core.features.msp import folder_template
from papermerge.core.features.msp.stands import relocate_measure_stands
from papermerge.core.features.msp.db import orm
from papermerge.core.features.msp.htmlutil import is_empty_body, sanitize_msp_html
from papermerge.core.features.msp.schema import (
    MspSectionInput,
    NewMspType,
)
from papermerge.core.features.nodes.db import orm as nodes_orm
from papermerge.core.features.nodes.db.api import (
    create_folder as nodes_create_folder,
    hard_delete_subtree,
)
from papermerge.core.features.nodes.schema import NewFolder
from papermerge.core.schemas.error import Error


# --------------------------------------------------------------------------- #
# Types (виды МСП)
# --------------------------------------------------------------------------- #
async def create_msp_type(
    db_session: AsyncSession, attrs: NewMspType
) -> orm.MspType:
    msp_type = orm.MspType(name=attrs.name, description=attrs.description)
    db_session.add(msp_type)
    await db_session.flush()
    for i, section in enumerate(attrs.sections):
        db_session.add(
            orm.MspTypeSection(
                msp_type_id=msp_type.id,
                title=section.title,
                sort_order=i,
            )
        )
    await db_session.commit()
    return await get_msp_type(db_session, msp_type.id)


async def list_msp_types(db_session: AsyncSession) -> list[orm.MspType]:
    stmt = (
        select(orm.MspType)
        .options(selectinload(orm.MspType.sections))
        .order_by(orm.MspType.name)
    )
    return list((await db_session.execute(stmt)).scalars().all())


async def get_msp_type(
    db_session: AsyncSession, msp_type_id: UUID
) -> orm.MspType | None:
    stmt = (
        select(orm.MspType)
        .options(selectinload(orm.MspType.sections))
        .where(orm.MspType.id == msp_type_id)
    )
    return (await db_session.execute(stmt)).scalar_one_or_none()


async def update_msp_type(
    db_session: AsyncSession,
    msp_type_id: UUID,
    *,
    name: str | None = None,
    description: str | None = None,
    sections: list | None = None,
) -> orm.MspType | None:
    """Update a measure type, optionally replacing its section list.

    ``sections`` is the full ordered list. Existing ids are renamed and
    reordered; missing ids are deleted; items without an id are created.
    Measure instances keep their own section bodies and their own titles.
    A type rename is copied only onto sections that still show the previous
    template title, so a name edited on one measure stays there.
    """
    msp_type = await get_msp_type(db_session, msp_type_id)
    if msp_type is None:
        return None

    if name is not None and name.strip():
        msp_type.name = name.strip()
    if description is not None:
        stripped = description.strip()
        msp_type.description = stripped or None

    if sections is not None:
        existing = {s.id: s for s in msp_type.sections}
        kept_ids: set[UUID] = set()
        new_rows: list[orm.MspTypeSection] = []
        for i, item in enumerate(sections):
            title = item.title.strip()
            if not title:
                continue
            sid = item.id
            if sid is not None and sid in existing:
                section = existing[sid]
                old_title = section.title
                if old_title != title:
                    section.title = title
                    # Measures that still show the template title follow the
                    # rename. A title edited on one measure stays on that
                    # measure and is not copied onto the others.
                    stmt = (
                        update(orm.MspSection)
                        .where(
                            orm.MspSection.type_section_id == section.id,
                            orm.MspSection.title == old_title,
                        )
                        .values(title=title)
                    )
                    await db_session.execute(stmt)
                section.sort_order = i
                kept_ids.add(sid)
            else:
                new_rows.append(
                    orm.MspTypeSection(
                        msp_type_id=msp_type.id,
                        title=title,
                        sort_order=i,
                    )
                )
        for section in list(msp_type.sections):
            if section.id not in kept_ids:
                msp_type.sections.remove(section)
        msp_type.sections.extend(new_rows)

    await db_session.commit()
    db_session.expire(msp_type)
    return await get_msp_type(db_session, msp_type_id)


async def add_msp_type_section(
    db_session: AsyncSession,
    msp_type_id: UUID,
    title: str,
    index: int | None = None,
) -> orm.MspTypeSection | None:
    """Add a section to a measure type at an arbitrary position.

    ``index`` is the zero-based insertion position in the current ordered
    list (0 = first); when omitted or out of range the section is appended
    at the end. After the insertion ``sort_order`` is renumbered 0..N.
    """
    msp_type = await get_msp_type(db_session, msp_type_id)
    if msp_type is None:
        return None
    sections = sorted(msp_type.sections, key=lambda s: s.sort_order)
    insert_at = max(0, min(index, len(sections))) if index is not None else len(sections)
    section = orm.MspTypeSection(
        msp_type_id=msp_type_id, title=title.strip(), sort_order=insert_at
    )
    db_session.add(section)
    sections = sections[:insert_at] + [section] + sections[insert_at:]
    for i, s in enumerate(sections):
        s.sort_order = i
    await db_session.commit()
    return section


async def reorder_msp_type_sections(
    db_session: AsyncSession, msp_type_id: UUID, order: list[UUID]
) -> orm.MspType | None:
    """Move sections within a type: ``order`` is the full new id order.

    Raises ``ValueError`` when the list is not exactly the type's set of
    sections (duplicates, unknown ids, or a missing id).
    """
    msp_type = await get_msp_type(db_session, msp_type_id)
    if msp_type is None:
        return None
    sections_by_id = {s.id: s for s in msp_type.sections}
    if set(order) != set(sections_by_id) or len(order) != len(sections_by_id):
        raise ValueError(
            "order must contain each section of the type exactly once"
        )
    for i, section_id in enumerate(order):
        sections_by_id[section_id].sort_order = i
    await db_session.commit()
    return await get_msp_type(db_session, msp_type_id)


async def delete_msp_type(db_session: AsyncSession, msp_type_id: UUID) -> None:
    msp_type = await db_session.get(orm.MspType, msp_type_id)
    if msp_type is None:
        return
    await db_session.delete(msp_type)
    await db_session.commit()


# --------------------------------------------------------------------------- #
# Measures (меры МСП)
# --------------------------------------------------------------------------- #
def _inputs_own_structure(inputs: list[MspSectionInput]) -> bool:
    """True when the client is saving this measure's own section list."""
    return any(inp.persist for inp in inputs)


async def _sections_from_inputs(
    db_session: AsyncSession,
    msp_type: orm.MspType,
    inputs: list[MspSectionInput],
) -> list[orm.MspSection]:
    """Build MspSection rows from the supplied inputs.

    Order in ``inputs`` is the order of this measure. Titles are stored on
    the section itself: a rename here does not change the type or any other
    measure. A section with an empty body is stored only when ``persist`` is
    set, so the measure can keep a not-yet-filled section in its own list.
    Without ``persist``, an empty body still means "not part of the measure".

    ``hidden`` is passed through: hidden sections keep their text but are
    not rendered in the measure view or PDF.
    """
    type_sections = {ts.id: ts for ts in msp_type.sections}
    type_sections_by_title = {ts.title: ts for ts in msp_type.sections}

    result: list[orm.MspSection] = []
    for inp in inputs:
        body = sanitize_msp_html((inp.body or "").strip())
        ts = None
        if inp.type_section_id is not None:
            ts = type_sections.get(inp.type_section_id)
        elif not inp.persist:
            # Older clients identify a template section by its title.
            # A persisted row with no type id is a section of this measure only.
            ts = type_sections_by_title.get(inp.title.strip())
        # A non-empty input title renames the section for this measure only;
        # otherwise the type section title is used (snapshot).
        title = inp.title.strip() or (ts.title if ts is not None else "")
        if not title:
            continue
        if is_empty_body(body) and not inp.persist:
            continue
        result.append(
            orm.MspSection(
                title=title,
                body=body,
                hidden=inp.hidden,
                sort_order=len(result),
                type_section_id=ts.id if ts is not None else None,
            )
        )
    return result


async def create_msp(
    db_session: AsyncSession,
    *,
    parent_id: UUID,
    title: str,
    msp_type_id: UUID,
    sections: list[MspSectionInput],
) -> tuple[orm.Msp | None, UUID | None, Error | None]:
    """Create a measure: a folder node (anchor) + the measure + its sections."""
    msp_type = await get_msp_type(db_session, msp_type_id)
    if msp_type is None:
        return None, None, Error(messages=["Measure type not found"])

    folder, _ = await nodes_create_folder(
        db_session,
        NewFolder(title=title, ctype="folder", parent_id=parent_id),
    )
    if folder is None:
        return None, None, Error(messages=["Could not create the folder node"])

    # Standard folders inside the measure folder (idempotent tree; the
    # transaction is committed together with the measure below).
    await folder_template.create_default_msp_folders(
        db_session, parent_id=folder.id
    )

    msp = orm.Msp(
        node_id=folder.id,
        msp_type_id=msp_type_id,
        sections_custom=_inputs_own_structure(sections),
    )
    db_session.add(msp)
    await db_session.flush()

    # The measure is brand new, so attach sections by FK (extending the not-yet
    # loaded relationship would trigger a lazy load).
    for section in await _sections_from_inputs(db_session, msp_type, sections):
        section.msp_id = msp.id
        db_session.add(section)

    await ensure_default_normative_folders(db_session, msp.id)
    await relocate_measure_stands(db_session, msp, title)

    await db_session.commit()
    created = await get_msp(db_session, msp.id)
    return created, folder.id, None


async def list_msps(db_session: AsyncSession) -> list[orm.Msp]:
    stmt = (
        select(orm.Msp)
        .options(
            selectinload(orm.Msp.msp_type),
            selectinload(orm.Msp.sections),
        )
        .order_by(orm.Msp.created_at)
    )
    return list((await db_session.execute(stmt)).scalars().all())


async def get_msp(db_session: AsyncSession, msp_id: UUID) -> orm.Msp | None:
    stmt = (
        select(orm.Msp)
        .options(
            selectinload(orm.Msp.msp_type),
            selectinload(orm.Msp.sections),
        )
        .where(orm.Msp.id == msp_id)
    )
    return (await db_session.execute(stmt)).scalar_one_or_none()


async def get_msp_by_node(
    db_session: AsyncSession, node_id: UUID
) -> orm.Msp | None:
    stmt = (
        select(orm.Msp)
        .options(
            selectinload(orm.Msp.msp_type),
            selectinload(orm.Msp.sections),
        )
        .where(orm.Msp.node_id == node_id)
    )
    return (await db_session.execute(stmt)).scalar_one_or_none()


async def update_msp(
    db_session: AsyncSession,
    *,
    msp_id: UUID,
    title: str | None = None,
    sections: list[MspSectionInput] | None = None,
) -> orm.Msp | None:
    msp = await get_msp(db_session, msp_id)
    if msp is None:
        return None

    if sections is not None:
        if _inputs_own_structure(sections):
            msp.sections_custom = True
        msp_type = await get_msp_type(db_session, msp.msp_type_id)
        new_sections = await _sections_from_inputs(db_session, msp_type, sections)
        # Replace the sections through the relationship so the ORM stays
        # consistent: dropping from the collection deletes (delete-orphan),
        # attaching sets the FK and registers the new rows.
        for section in list(msp.sections):
            msp.sections.remove(section)
        msp.sections.extend(new_sections)

    node_title = (
        await db_session.execute(
            select(nodes_orm.Node.title).where(nodes_orm.Node.id == msp.node_id)
        )
    ).scalar_one()
    if title is not None and title.strip():
        node_title = title.strip()
        stmt = (
            update(nodes_orm.Node)
            .where(nodes_orm.Node.id == msp.node_id)
            .values(title=node_title)
        )
        await db_session.execute(stmt)

    await relocate_measure_stands(db_session, msp, node_title)

    await db_session.commit()
    # The session is configured with expire_on_commit=False, so force a clean
    # reload of the (possibly mutated) relationships before returning.
    db_session.expire(msp)
    return await get_msp(db_session, msp_id)


async def delete_msp(db_session: AsyncSession, msp_id: UUID) -> None:
    msp = await get_msp(db_session, msp_id)
    if msp is None:
        return

    # Stand files live outside the measure folder. Drop that folder first
    # (the FK is SET NULL) so deleting the measure does not leave them behind.
    stand_id = msp.stand_folder_id
    if stand_id is not None and stand_id != msp.node_id:
        msp.stand_folder_id = None
        await db_session.flush()
        await hard_delete_subtree(db_session, stand_id)

    # Delete the measure first (ORM cascades to its sections), then the
    # anchor folder together with everything inside it (standard subfolders
    # and documents). Deleting the node first would trigger the DB-level
    # ON DELETE CASCADE on msps.node_id and leave the ORM to delete an already
    # gone row.
    await db_session.delete(msp)

    await hard_delete_subtree(db_session, msp.node_id)

    await db_session.commit()


# --------------------------------------------------------------------------- #
# Normative registry + links
# --------------------------------------------------------------------------- #
async def _get_or_create_owned_folder(
    db_session: AsyncSession,
    *,
    parent_id: UUID,
    title: str,
    group_id: UUID | None,
    user_id: UUID | None,
) -> UUID:
    from papermerge.core.features.nodes.db.node_titles import (
        find_folder_id_by_title,
        next_sort_index,
        revive_trashed_node,
    )

    existing = await find_folder_id_by_title(
        db_session,
        parent_id=parent_id,
        title=title,
        user_id=user_id,
        group_id=group_id,
        trashed=False,
    )
    if existing is not None:
        return existing

    trashed = await find_folder_id_by_title(
        db_session,
        parent_id=parent_id,
        title=title,
        user_id=user_id,
        group_id=group_id,
        trashed=True,
    )
    if trashed is not None:
        await revive_trashed_node(db_session, trashed)
        return trashed

    folder_id = uuid.uuid4()
    db_session.add(
        nodes_orm.Folder(
            id=folder_id,
            user_id=user_id,
            group_id=group_id,
            title=title,
            parent_id=parent_id,
            ctype="folder",
            sort_index=await next_sort_index(db_session, parent_id),
        )
    )
    await db_session.flush()
    return folder_id


async def ensure_normative_registry(
    db_session: AsyncSession,
) -> tuple[UUID | None, dict[str, UUID], str | None]:
    """Ensure the central NPA folder tree exists under the portal root.

    Creates ``Нормативные правовые акты/{Федеральные,Региональные}``
    if missing. Renames a legacy root title when found.
    Returns ``(registry_folder_id, {bucket_title: folder_id}, error)``.
    Does not commit — the caller owns the transaction.
    """
    from papermerge.core.features.nodes.db.node_titles import find_folder_id_by_title
    from papermerge.core.features.portal.db import api as portal_dbapi

    root_id = await portal_dbapi.get_portal_root_id(db_session)
    group_id = await portal_dbapi.get_portal_group_id(db_session)
    if root_id is None:
        return None, {}, "portal_not_configured"
    if group_id is None:
        group_id = (
            await db_session.execute(
                select(nodes_orm.Node.group_id).where(nodes_orm.Node.id == root_id)
            )
        ).scalar_one_or_none()
    if group_id is None:
        return None, {}, "portal_not_configured"

    # Prefer the canonical title; rename a leftover legacy folder if needed.
    registry_id = await find_folder_id_by_title(
        db_session,
        parent_id=root_id,
        title=folder_template.NORMATIVE_REGISTRY_FOLDER,
        user_id=None,
        group_id=group_id,
        trashed=False,
    )
    if registry_id is None:
        for legacy_title in folder_template.NORMATIVE_REGISTRY_FOLDER_LEGACY:
            legacy_id = await find_folder_id_by_title(
                db_session,
                parent_id=root_id,
                title=legacy_title,
                user_id=None,
                group_id=group_id,
                trashed=False,
            )
            if legacy_id is None:
                continue
            await db_session.execute(
                update(nodes_orm.Node)
                .where(nodes_orm.Node.id == legacy_id)
                .values(title=folder_template.NORMATIVE_REGISTRY_FOLDER)
            )
            await db_session.flush()
            registry_id = legacy_id
            break

    if registry_id is None:
        registry_id = await _get_or_create_owned_folder(
            db_session,
            parent_id=root_id,
            title=folder_template.NORMATIVE_REGISTRY_FOLDER,
            group_id=group_id,
            user_id=None,
        )
    buckets: dict[str, UUID] = {}
    for bucket in folder_template.NORMATIVE_BUCKETS:
        buckets[bucket] = await _get_or_create_owned_folder(
            db_session,
            parent_id=registry_id,
            title=bucket,
            group_id=group_id,
            user_id=None,
        )
    return registry_id, buckets, None


async def ensure_default_normative_folders(
    db_session: AsyncSession, msp_id: UUID
) -> list[orm.MspNormativeFolder]:
    """Create Федеральные/Региональные virtual folders when the measure has none."""
    existing = await list_normative_folders(db_session, msp_id)
    if existing:
        return existing
    created: list[orm.MspNormativeFolder] = []
    for i, title in enumerate(folder_template.NORMATIVE_BUCKETS):
        folder = orm.MspNormativeFolder(
            msp_id=msp_id, title=title, sort_order=i
        )
        db_session.add(folder)
        created.append(folder)
    await db_session.flush()
    return created


async def list_normative_folders(
    db_session: AsyncSession, msp_id: UUID
) -> list[orm.MspNormativeFolder]:
    stmt = (
        select(orm.MspNormativeFolder)
        .options(selectinload(orm.MspNormativeFolder.links))
        .where(orm.MspNormativeFolder.msp_id == msp_id)
        .order_by(orm.MspNormativeFolder.sort_order, orm.MspNormativeFolder.title)
    )
    return list((await db_session.execute(stmt)).scalars().all())


async def create_normative_folder(
    db_session: AsyncSession, *, msp_id: UUID, title: str
) -> tuple[orm.MspNormativeFolder | None, str | None]:
    title = title.strip()
    if not title:
        return None, "invalid_title"
    msp = await get_msp(db_session, msp_id)
    if msp is None:
        return None, "msp_not_found"

    dup = (
        await db_session.execute(
            select(orm.MspNormativeFolder).where(
                orm.MspNormativeFolder.msp_id == msp_id,
                orm.MspNormativeFolder.title == title,
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        return None, "duplicate_title"

    max_order = (
        await db_session.execute(
            select(
                func.coalesce(func.max(orm.MspNormativeFolder.sort_order), -1)
            ).where(orm.MspNormativeFolder.msp_id == msp_id)
        )
    ).scalar_one()
    folder = orm.MspNormativeFolder(
        msp_id=msp_id, title=title, sort_order=int(max_order) + 1
    )
    db_session.add(folder)
    await db_session.flush()
    return folder, None


async def update_normative_folder(
    db_session: AsyncSession,
    *,
    msp_id: UUID,
    folder_id: UUID,
    title: str,
) -> tuple[orm.MspNormativeFolder | None, str | None]:
    title = title.strip()
    if not title:
        return None, "invalid_title"
    folder = (
        await db_session.execute(
            select(orm.MspNormativeFolder).where(
                orm.MspNormativeFolder.id == folder_id,
                orm.MspNormativeFolder.msp_id == msp_id,
            )
        )
    ).scalar_one_or_none()
    if folder is None:
        return None, "folder_not_found"

    dup = (
        await db_session.execute(
            select(orm.MspNormativeFolder).where(
                orm.MspNormativeFolder.msp_id == msp_id,
                orm.MspNormativeFolder.title == title,
                orm.MspNormativeFolder.id != folder_id,
            )
        )
    ).scalar_one_or_none()
    if dup is not None:
        return None, "duplicate_title"

    folder.title = title
    await db_session.flush()
    return folder, None


async def delete_normative_folder(
    db_session: AsyncSession, *, msp_id: UUID, folder_id: UUID
) -> bool:
    folder = (
        await db_session.execute(
            select(orm.MspNormativeFolder).where(
                orm.MspNormativeFolder.id == folder_id,
                orm.MspNormativeFolder.msp_id == msp_id,
            )
        )
    ).scalar_one_or_none()
    if folder is None:
        return False
    await db_session.delete(folder)
    await db_session.flush()
    return True


async def list_measures_for_document(
    db_session: AsyncSession, document_id: UUID
) -> list[tuple[UUID, UUID, str, str, str]]:
    """Measures that link ``document_id``.

    Each row is ``(msp_id, node_id, measure_title, type_name, folder_title)``.
    Deleted measure folders are omitted.
    """
    stmt = (
        select(
            orm.Msp.id,
            orm.Msp.node_id,
            nodes_orm.Node.title,
            orm.MspType.name,
            orm.MspNormativeFolder.title,
        )
        .join(orm.MspNormativeLink, orm.MspNormativeLink.msp_id == orm.Msp.id)
        .join(nodes_orm.Node, nodes_orm.Node.id == orm.Msp.node_id)
        .join(orm.MspType, orm.MspType.id == orm.Msp.msp_type_id)
        .join(
            orm.MspNormativeFolder,
            orm.MspNormativeFolder.id == orm.MspNormativeLink.folder_id,
        )
        .where(
            orm.MspNormativeLink.document_id == document_id,
            nodes_orm.Node.deleted_at.is_(None),
        )
        .order_by(nodes_orm.Node.title, orm.MspNormativeFolder.title)
    )
    rows = (await db_session.execute(stmt)).all()
    return [
        (msp_id, node_id, title or "", type_name or "", folder_title or "")
        for msp_id, node_id, title, type_name, folder_title in rows
    ]


async def list_normative_links(
    db_session: AsyncSession, msp_id: UUID
) -> list[tuple[orm.MspNormativeLink, str]]:
    """Return ``(link, document_title)`` rows for a measure."""
    stmt = (
        select(orm.MspNormativeLink, nodes_orm.Node.title)
        .join(nodes_orm.Node, nodes_orm.Node.id == orm.MspNormativeLink.document_id)
        .where(
            orm.MspNormativeLink.msp_id == msp_id,
            nodes_orm.Node.deleted_at.is_(None),
        )
        .order_by(
            orm.MspNormativeLink.folder_id,
            orm.MspNormativeLink.sort_order,
        )
    )
    return list((await db_session.execute(stmt)).all())


async def create_normative_link(
    db_session: AsyncSession,
    *,
    msp_id: UUID,
    document_id: UUID,
    folder_id: UUID,
) -> tuple[orm.MspNormativeLink | None, str | None]:
    """Attach a central registry document to a virtual normative folder.

    Returns ``(link, error_code)``. Does not commit.
    """
    from papermerge.core.features.portal.db import api as portal_dbapi

    msp = await get_msp(db_session, msp_id)
    if msp is None:
        return None, "msp_not_found"

    folder = (
        await db_session.execute(
            select(orm.MspNormativeFolder).where(
                orm.MspNormativeFolder.id == folder_id,
                orm.MspNormativeFolder.msp_id == msp_id,
            )
        )
    ).scalar_one_or_none()
    if folder is None:
        return None, "folder_not_found"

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
        return None, "document_not_found"

    registry_id, _buckets, err = await ensure_normative_registry(db_session)
    if err or registry_id is None:
        return None, err or "portal_not_configured"

    subtree = await portal_dbapi.get_portal_subtree_node_ids(db_session, registry_id)
    if document_id not in subtree:
        return None, "document_not_in_registry"

    existing = (
        await db_session.execute(
            select(orm.MspNormativeLink).where(
                orm.MspNormativeLink.msp_id == msp_id,
                orm.MspNormativeLink.document_id == document_id,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return None, "already_linked"

    max_order = (
        await db_session.execute(
            select(
                func.coalesce(func.max(orm.MspNormativeLink.sort_order), -1)
            ).where(
                orm.MspNormativeLink.msp_id == msp_id,
                orm.MspNormativeLink.folder_id == folder_id,
            )
        )
    ).scalar_one()
    sort_order = int(max_order) + 1

    link = orm.MspNormativeLink(
        msp_id=msp_id,
        folder_id=folder_id,
        document_id=document_id,
        sort_order=sort_order,
    )
    db_session.add(link)
    await db_session.flush()
    return link, None


async def delete_normative_link(
    db_session: AsyncSession, *, msp_id: UUID, link_id: UUID
) -> bool:
    link = (
        await db_session.execute(
            select(orm.MspNormativeLink).where(
                orm.MspNormativeLink.id == link_id,
                orm.MspNormativeLink.msp_id == msp_id,
            )
        )
    ).scalar_one_or_none()
    if link is None:
        return False
    await db_session.delete(link)
    await db_session.flush()
    return True
