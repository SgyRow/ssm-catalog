"""News posts can attach handbook articles and uploaded handbook files."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from papermerge.core.features.handbook.db import api as hb_api
from papermerge.core.features.handbook.db import orm as hb_orm
from papermerge.core.features.portal.db import api as portal_dbapi


@pytest.mark.asyncio
async def test_news_attaches_handbook_article_and_file_in_given_order(
    db_session: AsyncSession, make_user, make_document
):
    author = await make_user("news_hb_author")
    doc = await make_document(
        title="каталог.pdf", parent=author.home_folder, user=author
    )
    article, err = await hb_api.create_article(
        db_session,
        title="Памятка",
        body="<p>текст</p>",
        author_id=author.id,
    )
    assert err is None
    assert article is not None
    handbook_file = hb_orm.HandbookArticle(
        title="бланк.pdf",
        body="",
        kind="file",
        file_filename="бланк.pdf",
        file_content_type="application/pdf",
        file_size_bytes=12,
        author_id=author.id,
    )
    db_session.add(handbook_file)
    await db_session.flush()

    future = datetime.now(timezone.utc) + timedelta(days=3)
    created = await portal_dbapi.create_portal_news(
        db_session,
        user_id=author.id,
        title="Ссылка на справочник",
        body="",
        attachment_node_ids=[],
        expires_at=future,
        attachment_refs=[
            ("handbook", article["id"]),
            ("node", doc.id),
            ("handbook", handbook_file.id),
        ],
    )

    attachments = created["attachments"]
    assert [item["handbook_article_id"] for item in attachments] == [
        article["id"],
        None,
        handbook_file.id,
    ]
    assert attachments[0]["node_id"] is None
    assert attachments[0]["ctype"] == "article"
    assert attachments[0]["title"] == "Памятка"
    assert attachments[1]["node_id"] == doc.id
    assert attachments[2]["ctype"] == "file"
    assert attachments[2]["title"] == "бланк.pdf"

    updated = await portal_dbapi.update_portal_news(
        db_session,
        news_id=created["id"],
        title="Новый заголовок",
        body=None,
        attachment_node_ids=None,
        replace_attachments=False,
    )
    assert updated is not None
    assert updated["title"] == "Новый заголовок"
    assert [item["title"] for item in updated["attachments"]] == [
        "Памятка",
        "каталог.pdf",
        "бланк.pdf",
    ]


@pytest.mark.asyncio
async def test_validate_handbook_attachment_requires_existing_article(
    db_session: AsyncSession, make_user
):
    author = await make_user("news_hb_missing")
    with pytest.raises(ValueError, match="handbook_attachment_missing"):
        await portal_dbapi.validate_portal_news_attachment_refs(
            db_session,
            author.id,
            [("handbook", uuid.uuid4())],
        )
