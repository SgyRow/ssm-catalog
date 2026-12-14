"""Documents opened in the viewer can list the news posts that attach them."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core.features.portal.db import api as portal_dbapi
from papermerge.core.features.portal.db import orm as portal_orm


@pytest.mark.asyncio
async def test_list_news_for_document_returns_only_linked_posts(
    db_session: AsyncSession, make_user, make_document
):
    author = await make_user("news_link_author")
    doc = await make_document(title="акт.pdf", parent=author.home_folder, user=author)
    other = await make_document(
        title="другой.pdf", parent=author.home_folder, user=author
    )
    future = datetime.now(timezone.utc) + timedelta(days=5)
    past = datetime.now(timezone.utc) - timedelta(hours=2)

    linked_live = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Живая новость",
        body="",
        attachment_node_ids=[doc.id],
        expires_at=future,
    )
    linked_archived = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Архивная новость",
        body="",
        attachment_node_ids=[doc.id],
        expires_at=past,
    )
    await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Чужая новость",
        body="",
        attachment_node_ids=[other.id],
        expires_at=future,
    )
    # now() is the transaction timestamp, so both inserts share created_at and
    # "newest first" is undefined until the timestamps differ.
    older = datetime.now(timezone.utc) - timedelta(days=1)
    newer = datetime.now(timezone.utc)
    await db_session.execute(
        update(portal_orm.PortalNews)
        .where(portal_orm.PortalNews.id == linked_live["id"])
        .values(created_at=older)
    )
    await db_session.execute(
        update(portal_orm.PortalNews)
        .where(portal_orm.PortalNews.id == linked_archived["id"])
        .values(created_at=newer)
    )
    await db_session.commit()

    rows = await portal_dbapi.list_news_for_document(db_session, doc.id)
    by_id = {row["id"]: row for row in rows}

    assert set(by_id) == {linked_live["id"], linked_archived["id"]}
    assert by_id[linked_live["id"]]["title"] == "Живая новость"
    assert by_id[linked_live["id"]]["is_archived"] is False
    assert by_id[linked_archived["id"]]["is_archived"] is True
    assert rows[0]["id"] == linked_archived["id"]
