from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core.features.feedback.db import orm as fb_orm
from papermerge.core.features.users.db.orm import User
from papermerge.core.features.users.schema import user_display_name

PREVIEW_LEN = 160


def _preview(body: str) -> str:
    return " ".join(body.split())[:PREVIEW_LEN]


def _now() -> datetime:
    return datetime.now(UTC)


def _shown_name(
    username: str | None, first_name: str | None, last_name: str | None
) -> str | None:
    if not username:
        return None
    return user_display_name(first_name, last_name, username)


async def get_thread_by_user(
    db_session: AsyncSession, user_id: UUID
) -> fb_orm.FeedbackThread | None:
    stmt = select(fb_orm.FeedbackThread).where(
        fb_orm.FeedbackThread.user_id == user_id
    )
    return (await db_session.execute(stmt)).scalar_one_or_none()


async def get_thread(
    db_session: AsyncSession, thread_id: UUID
) -> fb_orm.FeedbackThread | None:
    stmt = select(fb_orm.FeedbackThread).where(fb_orm.FeedbackThread.id == thread_id)
    return (await db_session.execute(stmt)).scalar_one_or_none()


async def get_or_create_thread(
    db_session: AsyncSession, user_id: UUID
) -> fb_orm.FeedbackThread:
    thread = await get_thread_by_user(db_session, user_id)
    if thread is not None:
        return thread
    thread = fb_orm.FeedbackThread(
        user_id=user_id,
        last_message_at=_now(),
        last_preview="",
        unread_for_staff=0,
        unread_for_user=0,
    )
    db_session.add(thread)
    await db_session.flush()
    return thread


async def list_messages(
    db_session: AsyncSession, thread_id: UUID
) -> list[tuple[fb_orm.FeedbackMessage, str | None]]:
    stmt = (
        select(
            fb_orm.FeedbackMessage,
            User.username,
            User.first_name,
            User.last_name,
        )
        .outerjoin(User, User.id == fb_orm.FeedbackMessage.author_id)
        .where(fb_orm.FeedbackMessage.thread_id == thread_id)
        .order_by(fb_orm.FeedbackMessage.created_at.asc())
    )
    rows = (await db_session.execute(stmt)).all()
    return [
        (row[0], _shown_name(row[1], row[2], row[3])) for row in rows
    ]


async def add_message(
    db_session: AsyncSession,
    *,
    thread: fb_orm.FeedbackThread,
    author_id: UUID,
    body: str,
    from_staff: bool,
) -> fb_orm.FeedbackMessage:
    message = fb_orm.FeedbackMessage(
        thread_id=thread.id,
        author_id=author_id,
        body=body,
        from_staff=from_staff,
        created_at=_now(),
    )
    db_session.add(message)
    thread.last_message_at = _now()
    thread.last_preview = _preview(body)
    if from_staff:
        thread.unread_for_user += 1
        thread.unread_for_staff = 0
    else:
        thread.unread_for_staff += 1
        thread.unread_for_user = 0
        thread.archived_at = None
    await db_session.flush()
    return message


def mark_user_read(thread: fb_orm.FeedbackThread) -> None:
    thread.unread_for_user = 0


def mark_staff_read(thread: fb_orm.FeedbackThread) -> None:
    thread.unread_for_staff = 0


def archive_thread(thread: fb_orm.FeedbackThread) -> None:
    thread.archived_at = _now()
    thread.unread_for_staff = 0


async def list_threads(
    db_session: AsyncSession,
) -> list[tuple[fb_orm.FeedbackThread, str]]:
    stmt = (
        select(
            fb_orm.FeedbackThread,
            User.username,
            User.first_name,
            User.last_name,
        )
        .join(User, User.id == fb_orm.FeedbackThread.user_id)
        .order_by(
            fb_orm.FeedbackThread.last_message_at.desc(),
            fb_orm.FeedbackThread.id.desc(),
        )
    )
    rows = (await db_session.execute(stmt)).all()
    return [
        (row[0], _shown_name(row[1], row[2], row[3]) or row[1]) for row in rows
    ]


async def delete_message(
    db_session: AsyncSession,
    thread: fb_orm.FeedbackThread,
    message_id: UUID,
) -> bool:
    message = await db_session.get(fb_orm.FeedbackMessage, message_id)
    if message is None or message.thread_id != thread.id:
        return False
    recent_ids = list(
        (
            await db_session.scalars(
                select(fb_orm.FeedbackMessage.id)
                .where(fb_orm.FeedbackMessage.thread_id == thread.id)
                .order_by(fb_orm.FeedbackMessage.created_at.desc())
            )
        ).all()
    )
    in_user_unread = (
        message.from_staff
        and thread.unread_for_user > 0
        and message.id in recent_ids[: thread.unread_for_user]
    )
    in_staff_unread = (
        not message.from_staff
        and thread.unread_for_staff > 0
        and message.id in recent_ids[: thread.unread_for_staff]
    )
    await db_session.delete(message)
    await db_session.flush()
    latest = (
        await db_session.execute(
            select(fb_orm.FeedbackMessage)
            .where(fb_orm.FeedbackMessage.thread_id == thread.id)
            .order_by(fb_orm.FeedbackMessage.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if latest is None:
        thread.last_preview = ""
        thread.unread_for_staff = 0
        thread.unread_for_user = 0
    else:
        thread.last_preview = _preview(latest.body)
        thread.last_message_at = latest.created_at
        if in_user_unread:
            thread.unread_for_user = max(0, thread.unread_for_user - 1)
        if in_staff_unread:
            thread.unread_for_staff = max(0, thread.unread_for_staff - 1)
    return True


async def delete_thread(db_session: AsyncSession, thread_id: UUID) -> bool:
    thread = await get_thread(db_session, thread_id)
    if thread is None:
        return False
    await db_session.delete(thread)
    await db_session.flush()
    return True


async def user_unread(db_session: AsyncSession, user_id: UUID) -> int:
    stmt = select(fb_orm.FeedbackThread.unread_for_user).where(
        fb_orm.FeedbackThread.user_id == user_id
    )
    value = (await db_session.execute(stmt)).scalar_one_or_none()
    return int(value or 0)


async def inbox_unread(db_session: AsyncSession) -> int:
    thread_stmt = select(
        func.coalesce(func.sum(fb_orm.FeedbackThread.unread_for_staff), 0)
    ).where(fb_orm.FeedbackThread.archived_at.is_(None))
    thread_unread = int((await db_session.execute(thread_stmt)).scalar_one() or 0)
    wish_stmt = select(func.count()).select_from(fb_orm.FeedbackWish).where(
        fb_orm.FeedbackWish.read_at.is_(None),
        fb_orm.FeedbackWish.archived_at.is_(None),
    )
    wish_unread = int((await db_session.execute(wish_stmt)).scalar_one() or 0)
    return thread_unread + wish_unread


async def add_wish(
    db_session: AsyncSession,
    *,
    author_id: UUID,
    subject: str,
    body: str,
) -> fb_orm.FeedbackWish:
    wish = fb_orm.FeedbackWish(
        author_id=author_id,
        subject=subject,
        body=body,
        created_at=_now(),
    )
    db_session.add(wish)
    await db_session.flush()
    return wish


async def get_wish(
    db_session: AsyncSession, wish_id: UUID
) -> fb_orm.FeedbackWish | None:
    stmt = select(fb_orm.FeedbackWish).where(fb_orm.FeedbackWish.id == wish_id)
    return (await db_session.execute(stmt)).scalar_one_or_none()


async def delete_wish(db_session: AsyncSession, wish_id: UUID) -> bool:
    wish = await get_wish(db_session, wish_id)
    if wish is None:
        return False
    await db_session.delete(wish)
    await db_session.flush()
    return True


def mark_wish_read(wish: fb_orm.FeedbackWish) -> None:
    if wish.read_at is None:
        wish.read_at = _now()


def archive_wish(wish: fb_orm.FeedbackWish) -> None:
    now = _now()
    wish.archived_at = now
    if wish.read_at is None:
        wish.read_at = now


async def delete_wish(db_session: AsyncSession, wish_id: UUID) -> bool:
    wish = await get_wish(db_session, wish_id)
    if wish is None:
        return False
    await db_session.delete(wish)
    await db_session.flush()
    return True


async def list_wishes(
    db_session: AsyncSession,
) -> list[tuple[fb_orm.FeedbackWish, str | None]]:
    stmt = (
        select(
            fb_orm.FeedbackWish,
            User.username,
            User.first_name,
            User.last_name,
        )
        .outerjoin(User, User.id == fb_orm.FeedbackWish.author_id)
        .order_by(
            fb_orm.FeedbackWish.created_at.desc(),
            fb_orm.FeedbackWish.id.desc(),
        )
    )
    rows = (await db_session.execute(stmt)).all()
    return [(row[0], _shown_name(row[1], row[2], row[3])) for row in rows]


async def display_name_by_id(db_session: AsyncSession, user_id: UUID) -> str | None:
    stmt = select(User.username, User.first_name, User.last_name).where(
        User.id == user_id
    )
    row = (await db_session.execute(stmt)).one_or_none()
    if row is None:
        return None
    return _shown_name(row[0], row[1], row[2])
