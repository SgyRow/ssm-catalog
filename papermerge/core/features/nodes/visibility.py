"""Node visibility resolution and access checks for guest / role-based browsing."""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from papermerge.core.features.nodes.db import orm as nodes_orm
from papermerge.core.features.nodes.db.visibility_orm import (
    NodeAccessLevel,
    NodeVisibility,
    NodeVisibilityRole,
)
from papermerge.core.features.roles.db.orm import users_roles_association
from papermerge.core.db.common import get_ancestors


@dataclass(frozen=True)
class EffectiveVisibility:
    access_level: NodeAccessLevel
    role_ids: frozenset[UUID]
    is_inherited: bool
    explicit_node_id: UUID | None


async def _is_superuser(db_session: AsyncSession, user_id: UUID) -> bool:
    from papermerge.core.features.users.db.orm import User

    return bool(
        await db_session.scalar(
            select(User.is_superuser).where(User.id == user_id)
        )
    )


async def _visibility_role_ids(
    db_session: AsyncSession, node_id: UUID
) -> frozenset[UUID]:
    rows = await db_session.scalars(
        select(NodeVisibilityRole.role_id).where(
            NodeVisibilityRole.node_id == node_id
        )
    )
    return frozenset(rows.all())


async def get_explicit_visibility(
    db_session: AsyncSession, node_id: UUID
) -> NodeVisibility | None:
    stmt = select(NodeVisibility).where(NodeVisibility.node_id == node_id)
    return (await db_session.scalars(stmt)).one_or_none()


async def resolve_effective_visibility(
    db_session: AsyncSession, node_id: UUID
) -> EffectiveVisibility:
    """Nearest explicit override on self or ancestors; default private."""
    chain = await get_ancestors(db_session, node_id, include_self=True)
    for nid, _title in reversed(chain):
        row = await get_explicit_visibility(db_session, nid)
        if row is not None:
            role_ids = await _visibility_role_ids(db_session, nid)
            return EffectiveVisibility(
                access_level=row.access_level,
                role_ids=role_ids,
                is_inherited=(nid != node_id),
                explicit_node_id=nid,
            )
    return EffectiveVisibility(
        access_level=NodeAccessLevel.private,
        role_ids=frozenset(),
        is_inherited=True,
        explicit_node_id=None,
    )


async def _user_role_ids(db_session: AsyncSession, user_id: UUID) -> set[UUID]:
    rows = await db_session.execute(
        select(users_roles_association.c.role_id).where(
            users_roles_association.c.user_id == user_id
        )
    )
    return {row.role_id for row in rows}


def _visibility_allows_viewer(
    effective: EffectiveVisibility,
    user_id: UUID | None,
    user_role_ids: set[UUID],
) -> bool:
    if effective.access_level == NodeAccessLevel.public:
        return True
    if effective.access_level == NodeAccessLevel.private:
        return False
    if user_id is None:
        return False
    if not effective.role_ids:
        return False
    return bool(user_role_ids & set(effective.role_ids))


async def can_view_node(
    db_session: AsyncSession,
    node_id: UUID,
    user_id: UUID | None,
) -> bool:
    """True when the viewer may see `node_id` (ownership, superuser, or visibility)."""
    node = await db_session.scalar(
        select(nodes_orm.Node).where(
            nodes_orm.Node.id == node_id,
            nodes_orm.Node.deleted_at.is_(None),
        )
    )
    if node is None:
        return False

    if user_id is not None:
        if await _is_superuser(db_session, user_id):
            return True
        # Personal home tree only — group membership does not bypass visibility.
        if node.user_id == user_id:
            return True
        from papermerge.core.db.common import _user_has_any_portal_perm_via_account_roles
        from papermerge.core.features.auth import scopes as auth_scopes
        from papermerge.core.features.portal.db import api as portal_dbapi

        portal_root = await portal_dbapi.get_portal_root_id(db_session)
        if portal_root is not None and node_id == portal_root:
            if await _user_has_any_portal_perm_via_account_roles(
                db_session, user_id, auth_scopes.PORTAL_VIEW
            ):
                return True

    if user_id is None:
        from papermerge.core.features.library_ts.db import (
            settings_api as library_settings_api,
        )

        catalog_root = await library_settings_api.get_catalog_root_id(db_session)
        if catalog_root is not None and node_id == catalog_root:
            return True

    user_roles: set[UUID] = set()
    if user_id is not None:
        user_roles = await _user_role_ids(db_session, user_id)

    effective = await resolve_effective_visibility(db_session, node_id)
    return _visibility_allows_viewer(effective, user_id, user_roles)


def visibility_summary_from_effective(effective: EffectiveVisibility) -> str:
    if effective.access_level == NodeAccessLevel.public:
        return "public"
    if effective.access_level == NodeAccessLevel.role_based:
        return "role_based"
    return "private"


@dataclass(frozen=True)
class ViewerAccess:
    user_id: UUID | None
    is_superuser: bool
    role_ids: set[UUID]
    portal_root_id: UUID | None
    catalog_root_id: UUID | None
    portal_view: bool


async def load_viewer_access(
    db_session: AsyncSession,
    user_id: UUID | None,
    node_ids: list[UUID],
) -> ViewerAccess:
    """Viewer facts shared by every sibling in one folder listing.

    ``can_view_node`` asks these once per child. A folder such as
    «Оформление стендов» has one child per measure, so that turns a
    page load into thousands of round-trips.
    """
    is_superuser = False
    role_ids: set[UUID] = set()
    portal_view = False
    portal_root_id = None
    catalog_root_id = None
    if user_id is not None:
        is_superuser = await _is_superuser(db_session, user_id)
        if not is_superuser:
            role_ids = await _user_role_ids(db_session, user_id)
        from papermerge.core.features.portal.db import api as portal_dbapi

        portal_root_id = await portal_dbapi.get_portal_root_id(db_session)
        if (
            portal_root_id is not None
            and portal_root_id in node_ids
            and not is_superuser
        ):
            from papermerge.core.db.common import (
                _user_has_any_portal_perm_via_account_roles,
            )
            from papermerge.core.features.auth import scopes as auth_scopes

            portal_view = await _user_has_any_portal_perm_via_account_roles(
                db_session, user_id, auth_scopes.PORTAL_VIEW
            )
    else:
        from papermerge.core.features.library_ts.db import (
            settings_api as library_settings_api,
        )

        catalog_root_id = await library_settings_api.get_catalog_root_id(
            db_session
        )
    return ViewerAccess(
        user_id=user_id,
        is_superuser=is_superuser,
        role_ids=role_ids,
        portal_root_id=portal_root_id,
        catalog_root_id=catalog_root_id,
        portal_view=portal_view,
    )


def viewer_can_see_node(viewer: ViewerAccess, node, effective: EffectiveVisibility) -> bool:
    """Same decision as ``can_view_node`` for a node already loaded with its effective visibility."""
    if viewer.user_id is not None:
        if viewer.is_superuser:
            return True
        if node.user_id == viewer.user_id:
            return True
        if (
            viewer.portal_root_id is not None
            and node.id == viewer.portal_root_id
            and viewer.portal_view
        ):
            return True
    elif (
        viewer.catalog_root_id is not None and node.id == viewer.catalog_root_id
    ):
        return True
    return _visibility_allows_viewer(effective, viewer.user_id, viewer.role_ids)


async def effective_visibility_for_siblings(
    db_session: AsyncSession,
    parent_id: UUID,
    node_ids: list[UUID],
) -> dict[UUID, EffectiveVisibility]:
    """Effective visibility of direct children.

    A child with its own row uses that row. Every other child inherits the
    parent's already-resolved visibility, which is the same walk
    ``resolve_effective_visibility`` would do per child.
    """
    if not node_ids:
        return {}
    parent_effective = await resolve_effective_visibility(db_session, parent_id)
    rows = (
        await db_session.scalars(
            select(NodeVisibility).where(NodeVisibility.node_id.in_(node_ids))
        )
    ).all()
    explicit = {row.node_id: row for row in rows}
    role_ids_by_node: dict[UUID, set[UUID]] = {}
    if explicit:
        role_rows = (
            await db_session.execute(
                select(
                    NodeVisibilityRole.node_id, NodeVisibilityRole.role_id
                ).where(NodeVisibilityRole.node_id.in_(list(explicit)))
            )
        ).all()
        for node_id, role_id in role_rows:
            role_ids_by_node.setdefault(node_id, set()).add(role_id)

    resolved: dict[UUID, EffectiveVisibility] = {}
    for node_id in node_ids:
        row = explicit.get(node_id)
        if row is None:
            resolved[node_id] = EffectiveVisibility(
                access_level=parent_effective.access_level,
                role_ids=parent_effective.role_ids,
                is_inherited=True,
                explicit_node_id=parent_effective.explicit_node_id,
            )
            continue
        resolved[node_id] = EffectiveVisibility(
            access_level=row.access_level,
            role_ids=frozenset(role_ids_by_node.get(node_id, ())),
            is_inherited=False,
            explicit_node_id=node_id,
        )
    return resolved
