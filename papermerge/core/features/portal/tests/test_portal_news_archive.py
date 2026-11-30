"""Placement deadline archives news, and pins stay private."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core.features.portal.db import api as portal_dbapi


def _ids(rows: list[dict]) -> set:
    return {row["id"] for row in rows}


@pytest.mark.asyncio
async def test_expired_news_leaves_the_live_feed(db_session: AsyncSession, make_user):
    author = await make_user("news_author")
    future = datetime.now(timezone.utc) + timedelta(days=3)
    past = datetime.now(timezone.utc) - timedelta(hours=1)
    live = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Ещё на главной",
        body="",
        attachment_node_ids=[],
        expires_at=future,
    )
    archived = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Уже в архиве",
        body="",
        attachment_node_ids=[],
        expires_at=past,
    )
    legacy = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Без срока",
        body="",
        attachment_node_ids=[],
    )
    await db_session.commit()

    active, _ = await portal_dbapi.list_portal_news(
        db_session, page=1, page_size=50, section="active"
    )
    archive, _ = await portal_dbapi.list_portal_news(
        db_session, page=1, page_size=50, section="archive"
    )

    assert live["id"] in _ids(active)
    assert legacy["id"] in _ids(active)
    assert archived["id"] not in _ids(active)
    assert archived["id"] in _ids(archive)
    assert live["id"] not in _ids(archive)
    assert archived["is_archived"] is True
    assert live["is_archived"] is False


@pytest.mark.asyncio
async def test_personal_pin_is_visible_only_to_its_owner(
    db_session: AsyncSession, make_user
):
    author = await make_user("pin_author")
    reader = await make_user("pin_reader")
    other = await make_user("pin_other")
    past = datetime.now(timezone.utc) - timedelta(days=2)
    archived = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Архивная",
        body="",
        attachment_node_ids=[],
        expires_at=past,
    )
    await portal_dbapi.set_portal_news_user_pin(
        db_session, news_id=archived["id"], user_id=reader.id, pinned=True
    )
    await db_session.commit()

    mine, total = await portal_dbapi.list_portal_news(
        db_session,
        page=1,
        page_size=20,
        section="pinned",
        user_id=reader.id,
    )
    theirs, their_total = await portal_dbapi.list_portal_news(
        db_session,
        page=1,
        page_size=20,
        section="pinned",
        user_id=other.id,
    )
    archive_for_reader, _ = await portal_dbapi.list_portal_news(
        db_session,
        page=1,
        page_size=20,
        section="archive",
        user_id=reader.id,
        prefer_user_pins=True,
    )

    assert total == 1
    assert mine[0]["id"] == archived["id"]
    assert mine[0]["pinned_by_me"] is True
    assert mine[0]["is_archived"] is True
    assert their_total == 0
    assert theirs == []
    assert archive_for_reader[0]["pinned_by_me"] is True

    await portal_dbapi.set_portal_news_user_pin(
        db_session, news_id=archived["id"], user_id=reader.id, pinned=False
    )
    await db_session.commit()
    _, after = await portal_dbapi.list_portal_news(
        db_session,
        page=1,
        page_size=20,
        section="pinned",
        user_id=reader.id,
    )
    assert after == 0


@pytest.mark.asyncio
async def test_manager_can_move_news_by_changing_deadline(
    db_session: AsyncSession, make_user
):
    author = await make_user("deadline_author")
    created = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Сдвигаемый срок",
        body="",
        attachment_node_ids=[],
        expires_at=datetime.now(timezone.utc) + timedelta(days=10),
    )
    moved = await portal_dbapi.update_portal_news(
        db_session,
        news_id=created["id"],
        title=None,
        body=None,
        attachment_node_ids=None,
        replace_attachments=False,
        expires_at=datetime.now(timezone.utc) - timedelta(minutes=5),
        update_expires_at=True,
    )
    await db_session.commit()

    assert moved is not None
    assert moved["is_archived"] is True
    active, _ = await portal_dbapi.list_portal_news(
        db_session, page=1, page_size=50, section="active"
    )
    assert created["id"] not in _ids(active)
