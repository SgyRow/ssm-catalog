"""REST API for the МСП (Measures of Social Support) feature."""

from typing import Annotated
from urllib.parse import quote
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Response,
    Security,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from papermerge.core import schema as core_schema
from papermerge.core.db import common as dbapi_common
from papermerge.core.db.engine import get_db
from papermerge.core.features.auth import get_current_user, scopes
from papermerge.core.features.msp import pdf as msp_pdf
from papermerge.core.features.msp.db import api, orm
from papermerge.core.features.msp.htmlutil import is_empty_body
from papermerge.core.features.msp.schema import (
    NewMsp,
    NewMspType,
    NewMspTypeSection,
    ReorderMspTypeSections,
    UpdateMspType,
    MspNormativeFolderCreate,
    MspNormativeFolderRead,
    MspNormativeFolderUpdate,
    DocumentMeasureRef,
    MspNormativeLinkCreate,
    MspNormativeLinkRead,
    MspRead,
    MspSectionRead,
    MspTypeRead,
    MspTypeSectionRead,
    NormativeRegistryBucket,
    NormativeRegistryRead,
    UpdateMsp,
)
from papermerge.core.features.msp.folder_template import (
    NORMATIVE_BUCKETS,
    NORMATIVE_REGISTRY_FOLDER,
)
from papermerge.core.features.library_ts.db import api as lib_ts_api
from papermerge.core.features.nodes.db import orm as nodes_orm
from papermerge.core.routers.common import OPEN_API_GENERIC_JSON_DETAIL

router = APIRouter(prefix="/msp", tags=["msp"])


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _require_superuser(user: core_schema.User) -> None:
    if not user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not enough permissions",
        )


def _type_read(msp_type: orm.MspType) -> MspTypeRead:
    return MspTypeRead(
        id=msp_type.id,
        name=msp_type.name,
        description=msp_type.description,
        created_at=msp_type.created_at,
        updated_at=msp_type.updated_at,
        sections=[
            MspTypeSectionRead(id=s.id, title=s.title, sort_order=s.sort_order)
            for s in sorted(msp_type.sections, key=lambda x: x.sort_order)
        ],
    )


async def _node_title(db_session: AsyncSession, node_id: UUID) -> str:
    stmt = select(nodes_orm.Node.title).where(nodes_orm.Node.id == node_id)
    return (await db_session.execute(stmt)).scalar_one_or_none() or ""


def _filled_section_content(sections) -> dict:
    """Title and body of sections that actually have text.

    Empty rows exist only to remember a measure's own section list. They
    are not a content change for people watching the measure.
    """
    return {
        s.type_section_id: (s.title, s.body or "")
        for s in sections
        if s.type_section_id and not is_empty_body(s.body or "")
    }


def _msp_read(msp: orm.Msp, title: str) -> MspRead:
    return MspRead(
        id=msp.id,
        node_id=msp.node_id,
        title=title,
        msp_type_id=msp.msp_type_id,
        msp_type_name=msp.msp_type.name if msp.msp_type else "",
        sections_custom=msp.sections_custom,
        sections=[
            MspSectionRead(
                id=s.id,
                type_section_id=s.type_section_id,
                title=s.title,
                body=s.body,
                hidden=s.hidden,
                sort_order=s.sort_order,
            )
            for s in sorted(msp.sections, key=lambda x: x.sort_order)
        ],
        created_at=msp.created_at,
        updated_at=msp.updated_at,
    )


async def _get_msp_or_404(db_session: AsyncSession, msp_id: UUID) -> orm.Msp:
    msp = await api.get_msp(db_session, msp_id)
    if msp is None:
        raise HTTPException(status_code=404, detail="Measure not found")
    return msp


# --------------------------------------------------------------------------- #
# Types (виды МСП)
# --------------------------------------------------------------------------- #
@router.get(
    "/types",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def list_msp_types(
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> list[MspTypeRead]:
    """List all measure types (with their sections)."""
    types = await api.list_msp_types(db_session)
    return [_type_read(t) for t in types]


@router.post(
    "/types",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "Administrator required",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def create_msp_type(
    payload: NewMspType,
    user: Annotated[core_schema.User, Security(get_current_user)],
    db_session: AsyncSession = Depends(get_db),
) -> MspTypeRead:
    """Create a new measure type with its sections."""
    _require_superuser(user)
    msp_type = await api.create_msp_type(db_session, payload)
    return _type_read(msp_type)


@router.get(
    "/types/{msp_type_id}",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def get_msp_type(
    msp_type_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspTypeRead:
    """Get a single measure type with its sections."""
    msp_type = await api.get_msp_type(db_session, msp_type_id)
    if msp_type is None:
        raise HTTPException(status_code=404, detail="Measure type not found")
    return _type_read(msp_type)


@router.patch(
    "/types/{msp_type_id}",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "Administrator required",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def update_msp_type(
    msp_type_id: UUID,
    payload: UpdateMspType,
    user: Annotated[core_schema.User, Security(get_current_user)],
    db_session: AsyncSession = Depends(get_db),
) -> MspTypeRead:
    """Update a measure type: name, description, and/or its sections."""
    _require_superuser(user)
    msp_type = await api.update_msp_type(
        db_session,
        msp_type_id,
        name=payload.name,
        description=payload.description,
        sections=payload.sections,
    )
    if msp_type is None:
        raise HTTPException(status_code=404, detail="Measure type not found")
    return _type_read(msp_type)


@router.post(
    "/types/{msp_type_id}/sections",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "Administrator required",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def add_msp_type_section(
    msp_type_id: UUID,
    payload: NewMspTypeSection,
    user: Annotated[core_schema.User, Security(get_current_user)],
    db_session: AsyncSession = Depends(get_db),
) -> MspTypeSectionRead:
    """Add a new section to an existing measure type.

    ``index`` is the zero-based insertion position in the current ordered
    list (0 = first); omit it to append at the end.
    """
    _require_superuser(user)
    section = await api.add_msp_type_section(
        db_session, msp_type_id, payload.title, index=payload.index
    )
    if section is None:
        raise HTTPException(status_code=404, detail="Measure type not found")
    return MspTypeSectionRead(id=section.id, title=section.title, sort_order=section.sort_order)


@router.post(
    "/types/{msp_type_id}/sections/reorder",
    responses={
        status.HTTP_400_BAD_REQUEST: {
            "description": "Invalid order",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
        status.HTTP_403_FORBIDDEN: {
            "description": "Administrator required",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def reorder_msp_type_sections(
    msp_type_id: UUID,
    payload: ReorderMspTypeSections,
    user: Annotated[core_schema.User, Security(get_current_user)],
    db_session: AsyncSession = Depends(get_db),
) -> MspTypeRead:
    """Move sections within a measure type.

    ``order`` is the full, ordered list of section ids; positions become
    the new order.
    """
    _require_superuser(user)
    try:
        msp_type = await api.reorder_msp_type_sections(
            db_session, msp_type_id, payload.order
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if msp_type is None:
        raise HTTPException(status_code=404, detail="Measure type not found")
    return _type_read(msp_type)


@router.delete(
    "/types/{msp_type_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "Administrator required",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def delete_msp_type(
    msp_type_id: UUID,
    user: Annotated[core_schema.User, Security(get_current_user)],
    db_session: AsyncSession = Depends(get_db),
) -> None:
    """Delete a measure type (its sections are removed too)."""
    _require_superuser(user)
    await api.delete_msp_type(db_session, msp_type_id)
    return None


# --------------------------------------------------------------------------- #
# Normative registry (central NPA store for new-template measures)
# --------------------------------------------------------------------------- #
@router.get(
    "/normative-registry",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
        status.HTTP_404_NOT_FOUND: {
            "description": "Portal not configured",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
    },
)
async def get_normative_registry(
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> NormativeRegistryRead:
    """Return (and create if missing) the central normative-acts folder tree."""
    registry_id, buckets, err = await api.ensure_normative_registry(db_session)
    if err or registry_id is None:
        raise HTTPException(status_code=404, detail="Portal not configured")
    await db_session.commit()
    await dbapi_common.require_node_perm(
        db_session,
        node_id=registry_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    return NormativeRegistryRead(
        folder_id=registry_id,
        title=NORMATIVE_REGISTRY_FOLDER,
        buckets=[
            NormativeRegistryBucket(title=title, folder_id=buckets[title])
            for title in NORMATIVE_BUCKETS
            if title in buckets
        ],
    )


def _link_read(link: orm.MspNormativeLink, title: str) -> MspNormativeLinkRead:
    return MspNormativeLinkRead(
        id=link.id,
        msp_id=link.msp_id,
        folder_id=link.folder_id,
        document_id=link.document_id,
        title=title,
        sort_order=link.sort_order,
    )


async def _folder_reads(
    db_session: AsyncSession, msp_id: UUID
) -> list[MspNormativeFolderRead]:
    await api.ensure_default_normative_folders(db_session, msp_id)
    folders = await api.list_normative_folders(db_session, msp_id)
    link_rows = await api.list_normative_links(db_session, msp_id)
    titles = {link.id: title for link, title in link_rows}
    result: list[MspNormativeFolderRead] = []
    for folder in folders:
        cleaned = []
        for link in sorted(folder.links, key=lambda x: x.sort_order):
            doc_title = titles.get(link.id)
            if doc_title is None:
                # Soft-deleted / missing document — skip.
                continue
            cleaned.append(_link_read(link, doc_title))
        result.append(
            MspNormativeFolderRead(
                id=folder.id,
                msp_id=folder.msp_id,
                title=folder.title,
                sort_order=folder.sort_order,
                links=cleaned,
            )
        )
    return result


@router.get(
    "/{msp_id}/normative-folders",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def list_msp_normative_folders(
    msp_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> list[MspNormativeFolderRead]:
    """List virtual normative folders (with links) for a measure."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    folders = await _folder_reads(db_session, msp_id)
    await db_session.commit()
    return folders


@router.post(
    "/{msp_id}/normative-folders",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_400_BAD_REQUEST: {
            "description": "Invalid folder",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
    },
)
async def create_msp_normative_folder(
    msp_id: UUID,
    payload: MspNormativeFolderCreate,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_UPDATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspNormativeFolderRead:
    """Create a virtual subfolder under the measure's normative section."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_UPDATE,
        user_id=user.id,
    )
    await api.ensure_default_normative_folders(db_session, msp_id)
    folder, err = await api.create_normative_folder(
        db_session, msp_id=msp_id, title=payload.title
    )
    if err == "duplicate_title":
        raise HTTPException(status_code=400, detail="Folder title already exists")
    if err or folder is None:
        raise HTTPException(status_code=400, detail=err or "Could not create folder")
    await db_session.commit()
    return MspNormativeFolderRead(
        id=folder.id,
        msp_id=folder.msp_id,
        title=folder.title,
        sort_order=folder.sort_order,
        links=[],
    )


@router.patch(
    "/{msp_id}/normative-folders/{folder_id}",
    responses={
        status.HTTP_400_BAD_REQUEST: {
            "description": "Invalid folder",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
    },
)
async def update_msp_normative_folder(
    msp_id: UUID,
    folder_id: UUID,
    payload: MspNormativeFolderUpdate,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_UPDATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspNormativeFolderRead:
    """Rename a virtual normative folder."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_UPDATE,
        user_id=user.id,
    )
    folder, err = await api.update_normative_folder(
        db_session, msp_id=msp_id, folder_id=folder_id, title=payload.title
    )
    if err == "folder_not_found":
        raise HTTPException(status_code=404, detail="Folder not found")
    if err == "duplicate_title":
        raise HTTPException(status_code=400, detail="Folder title already exists")
    if err or folder is None:
        raise HTTPException(status_code=400, detail=err or "Could not update folder")
    await db_session.commit()
    folders = await _folder_reads(db_session, msp_id)
    for item in folders:
        if item.id == folder_id:
            return item
    return MspNormativeFolderRead(
        id=folder.id,
        msp_id=folder.msp_id,
        title=folder.title,
        sort_order=folder.sort_order,
        links=[],
    )


@router.delete(
    "/{msp_id}/normative-folders/{folder_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def delete_msp_normative_folder(
    msp_id: UUID,
    folder_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_UPDATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> None:
    """Delete a virtual folder and its links (documents stay in the registry)."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_UPDATE,
        user_id=user.id,
    )
    deleted = await api.delete_normative_folder(
        db_session, msp_id=msp_id, folder_id=folder_id
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Folder not found")
    await db_session.commit()
    return None


@router.post(
    "/{msp_id}/normative-links",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_400_BAD_REQUEST: {
            "description": "Invalid link",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        },
    },
)
async def create_msp_normative_link(
    msp_id: UUID,
    payload: MspNormativeLinkCreate,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_UPDATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspNormativeLinkRead:
    """Attach a document from the central registry to a virtual folder."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_UPDATE,
        user_id=user.id,
    )
    link, err = await api.create_normative_link(
        db_session,
        msp_id=msp_id,
        document_id=payload.document_id,
        folder_id=payload.folder_id,
    )
    if err == "folder_not_found":
        raise HTTPException(status_code=400, detail="Folder not found")
    if err == "document_not_found":
        raise HTTPException(status_code=400, detail="Document not found")
    if err == "document_not_in_registry":
        raise HTTPException(
            status_code=400,
            detail="Document must be under the central normative registry",
        )
    if err == "already_linked":
        raise HTTPException(status_code=400, detail="Document already linked")
    if err or link is None:
        raise HTTPException(status_code=400, detail=err or "Could not create link")
    await db_session.commit()
    title = await _node_title(db_session, link.document_id)
    return _link_read(link, title)


@router.delete(
    "/{msp_id}/normative-links/{link_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def delete_msp_normative_link(
    msp_id: UUID,
    link_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_UPDATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> None:
    """Remove a normative-act link from a measure (does not delete the document)."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_UPDATE,
        user_id=user.id,
    )
    deleted = await api.delete_normative_link(
        db_session, msp_id=msp_id, link_id=link_id
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Link not found")
    await db_session.commit()
    return None


# --------------------------------------------------------------------------- #
# Measures (меры МСП)
# --------------------------------------------------------------------------- #
@router.post(
    "/",
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": f"No `{scopes.NODE_CREATE}` permission on the parent node",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def create_msp(
    payload: NewMsp,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_CREATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspRead:
    """Create a measure: a folder node plus its filled sections."""
    await dbapi_common.require_node_perm(
        db_session,
        node_id=payload.parent_id,
        codename=scopes.NODE_CREATE,
        user_id=user.id,
    )
    msp, _node_id, error = await api.create_msp(
        db_session,
        parent_id=payload.parent_id,
        title=payload.title,
        msp_type_id=payload.msp_type_id,
        sections=payload.sections,
    )
    if msp is None:
        message = error.messages[0] if error and error.messages else "Could not create measure"
        raise HTTPException(status_code=400, detail=message)
    return _msp_read(msp, title=payload.title)


@router.get(
    "/by-document/{document_id}",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def list_measures_for_document(
    document_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> list[DocumentMeasureRef]:
    """Measures that link this document, so the viewer can open them."""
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
    rows = await api.list_measures_for_document(db_session, document_id)
    visible: list[DocumentMeasureRef] = []
    for msp_id, node_id, title, type_name, folder_title in rows:
        if not await dbapi_common.has_node_perm(
            db_session,
            node_id=node_id,
            codename=scopes.NODE_VIEW,
            user_id=user.id,
        ):
            continue
        visible.append(
            DocumentMeasureRef(
                msp_id=msp_id,
                node_id=node_id,
                title=title,
                msp_type_name=type_name,
                folder_title=folder_title,
            )
        )
    return visible


@router.get(
    "/{msp_id}",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def get_msp(
    msp_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspRead:
    """Get a measure with its sections."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    title = await _node_title(db_session, msp.node_id)
    return _msp_read(msp, title=title)


@router.get(
    "/by-node/{node_id}",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def get_msp_by_node(
    node_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspRead | None:
    """Return the measure anchored to a folder node, if any.

    Used by the portal folder page to decide whether to render the МСП view.
    """
    await dbapi_common.require_node_perm(
        db_session,
        node_id=node_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    msp = await api.get_msp_by_node(db_session, node_id)
    if msp is None:
        return None
    title = await _node_title(db_session, msp.node_id)
    return _msp_read(msp, title=title)


@router.put(
    "/{msp_id}",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def update_msp(
    msp_id: UUID,
    payload: UpdateMsp,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_UPDATE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> MspRead:
    """Update a measure's title and/or sections."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_UPDATE,
        user_id=user.id,
    )
    old_title = await _node_title(db_session, msp.node_id)
    old_sections = _filled_section_content(msp.sections)
    updated = await api.update_msp(
        db_session, msp_id=msp_id, title=payload.title, sections=payload.sections
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Measure not found")
    title = await _node_title(db_session, updated.node_id)
    changed_type_section_ids = []
    if payload.sections is not None:
        new_sections = _filled_section_content(updated.sections)
        for key in set(old_sections) | set(new_sections):
            if key and old_sections.get(key) != new_sections.get(key):
                changed_type_section_ids.append(key)
    title_changed = bool(payload.title and payload.title.strip() != old_title)
    if changed_type_section_ids or title_changed:
        await lib_ts_api.notify_watched_msp_changed(
            db_session,
            msp_id=updated.id,
            node_id=updated.node_id,
            title=title,
            changed_type_section_ids=changed_type_section_ids,
            exclude_user_id=user.id,
        )
        await db_session.commit()
    return _msp_read(updated, title=title)


@router.delete(
    "/{msp_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def delete_msp(
    msp_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_DELETE])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> None:
    """Delete a measure and its anchor folder node."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_DELETE,
        user_id=user.id,
    )
    await api.delete_msp(db_session, msp_id)
    return None


@router.get(
    "/{msp_id}/pdf",
    responses={
        status.HTTP_403_FORBIDDEN: {
            "description": "No permission",
            "content": OPEN_API_GENERIC_JSON_DETAIL,
        }
    },
)
async def get_msp_pdf(
    msp_id: UUID,
    user: Annotated[
        core_schema.User, Security(get_current_user, scopes=[scopes.NODE_VIEW])
    ],
    db_session: AsyncSession = Depends(get_db),
) -> Response:
    """Render the measure to a PDF file (on the fly, from the stored sections)."""
    msp = await _get_msp_or_404(db_session, msp_id)
    await dbapi_common.require_node_perm(
        db_session,
        node_id=msp.node_id,
        codename=scopes.NODE_VIEW,
        user_id=user.id,
    )
    title = await _node_title(db_session, msp.node_id)
    data = msp_pdf.render_msp_pdf(msp, title)
    file_name = msp_pdf.pdf_file_name(title)
    quoted = quote(file_name)
    return Response(
        content=data,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename=msp.pdf; filename*=UTF-8''{quoted}"
        },
    )
