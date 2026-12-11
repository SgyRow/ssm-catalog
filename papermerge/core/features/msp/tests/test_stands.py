"""Stand materials are lifted out of measures into their own section."""

import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core.features.msp.db import api as msp_api
from papermerge.core.features.msp.db import orm as msp_orm
from papermerge.core.features.msp.folder_template import (
    INFORMATION_FOLDER,
    STANDS_SECTION_FOLDER,
)
from papermerge.core.features.msp.schema import MspSectionInput, NewMspType
from papermerge.core.features.msp.stands import ensure_stand_layout
from papermerge.core.features.nodes.db import orm as nodes_orm
from papermerge.core.features.portal.db import api as portal_dbapi


@pytest.mark.asyncio
async def test_stand_files_move_into_measure_folder(
    db_session: AsyncSession, make_user, make_document
):
    user = await make_user("stands_owner")
    root_id, group_id, err = await portal_dbapi.ensure_portal_bootstrap(db_session)
    assert err is None and root_id and group_id

    msp_type = await msp_api.create_msp_type(
        db_session, NewMspType(name=f"Стенды-{uuid.uuid4().hex[:8]}", sections=[])
    )
    await db_session.commit()

    measure_title = "Пособие на стенд"
    msp, node_id, create_err = await msp_api.create_msp(
        db_session,
        parent_id=user.home_folder_id,
        title=measure_title,
        msp_type_id=msp_type.id,
        sections=[MspSectionInput(title="Приём", body="Текст")],
    )
    assert create_err is None and msp is not None and node_id is not None

    info = (
        await db_session.scalars(
            select(nodes_orm.Folder).where(
                nodes_orm.Folder.parent_id == node_id,
                nodes_orm.Folder.title == INFORMATION_FOLDER,
                nodes_orm.Folder.deleted_at.is_(None),
            )
        )
    ).one()
    legacy = nodes_orm.Folder(
        id=uuid.uuid4(),
        title="На стенды",
        parent_id=info.id,
        user_id=info.user_id,
        group_id=info.group_id,
        ctype="folder",
    )
    db_session.add(legacy)
    await db_session.flush()
    doc = await make_document(title="Плакат.pdf", parent=legacy, user=user)
    await db_session.commit()

    stats = await ensure_stand_layout(db_session)
    await db_session.commit()

    assert stats.skipped is None
    assert stats.moved == 1
    assert stats.sources_removed == 1

    refreshed = await msp_api.get_msp(db_session, msp.id)
    assert refreshed is not None and refreshed.stand_folder_id is not None
    stand_folder = await db_session.get(nodes_orm.Node, refreshed.stand_folder_id)
    assert stand_folder is not None
    assert stand_folder.title == measure_title
    section = await db_session.get(nodes_orm.Node, stand_folder.parent_id)
    assert section is not None
    assert section.title == STANDS_SECTION_FOLDER
    assert section.parent_id == root_id
    from papermerge.core.features.nodes.db.visibility_orm import (
        NodeAccessLevel,
        NodeVisibility,
    )

    section_access = await db_session.get(NodeVisibility, section.id)
    assert section_access is not None
    assert section_access.access_level == NodeAccessLevel.public

    moved = await db_session.get(nodes_orm.Node, doc.id)
    assert moved is not None
    assert moved.parent_id == stand_folder.id

    legacy_row = await db_session.get(nodes_orm.Node, legacy.id)
    assert legacy_row is not None and legacy_row.deleted_at is not None

    info_titles = set(
        (
            await db_session.scalars(
                select(nodes_orm.Node.title).where(
                    nodes_orm.Node.parent_id == info.id,
                    nodes_orm.Node.deleted_at.is_(None),
                )
            )
        ).all()
    )
    assert "На стенды" not in info_titles

    again = await ensure_stand_layout(db_session)
    await db_session.commit()
    assert again.moved == 0
    assert again.sources_removed == 0

    updated = await msp_api.update_msp(
        db_session, msp_id=msp.id, title="Пособие переименовано"
    )
    assert updated is not None
    stand_id = refreshed.stand_folder_id
    section_id = section.id
    msp_id = msp.id
    db_session.expire_all()
    renamed = await db_session.get(nodes_orm.Node, stand_id)
    assert renamed is not None
    assert renamed.title == "Пособие переименовано"

    await msp_api.delete_msp(db_session, msp_id)
    db_session.expire_all()
    still_there = (
        await db_session.execute(
            select(nodes_orm.Node.id).where(nodes_orm.Node.id == stand_id)
        )
    ).scalar_one_or_none()
    assert still_there is None
    section_after = await db_session.get(nodes_orm.Node, section_id)
    assert section_after is not None and section_after.deleted_at is None


@pytest.mark.asyncio
async def test_measure_without_stand_files_gets_no_folder(
    db_session: AsyncSession, make_user
):
    user = await make_user("stands_empty")
    root_id, group_id, err = await portal_dbapi.ensure_portal_bootstrap(db_session)
    assert err is None and root_id and group_id

    msp_type = await msp_api.create_msp_type(
        db_session,
        NewMspType(name=f"Пустые стенды-{uuid.uuid4().hex[:8]}", sections=[]),
    )
    await db_session.commit()

    measure_title = "Мера без материалов на стенд"
    msp, node_id, create_err = await msp_api.create_msp(
        db_session,
        parent_id=user.home_folder_id,
        title=measure_title,
        msp_type_id=msp_type.id,
        sections=[MspSectionInput(title="Приём", body="Текст")],
    )
    assert create_err is None and msp is not None and node_id is not None
    assert msp.stand_folder_id is None

    stats = await ensure_stand_layout(db_session)
    await db_session.commit()
    assert stats.skipped is None

    refreshed = await msp_api.get_msp(db_session, msp.id)
    assert refreshed is not None and refreshed.stand_folder_id is None

    section_id = uuid.UUID(stats.section_id)
    titles = set(
        (
            await db_session.scalars(
                select(nodes_orm.Node.title).where(
                    nodes_orm.Node.parent_id == section_id,
                    nodes_orm.Node.deleted_at.is_(None),
                )
            )
        ).all()
    )
    assert measure_title not in titles

    renamed = await msp_api.update_msp(
        db_session, msp_id=msp.id, title="Мера без стенда переименована"
    )
    assert renamed is not None and renamed.stand_folder_id is None
