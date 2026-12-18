import {useGetFeedbackUnreadQuery} from "@/features/feedback/feedbackApiSlice"
import {
  CENTER_DOCS_SECTION,
  STANDS_SECTION
} from "@/features/msp/standSection"
import {useGetFolderQuery} from "@/features/nodes/apiSlice"
import {
  useGetPortalNodesQuery,
  useGetPortalRootQuery
} from "@/features/portal/portalApiSlice"
import {selectNavBarCollapsed} from "@/features/ui/uiSlice"
import {
  FEEDBACK_MANAGE,
  NODE_VIEW,
  PORTAL_FEED_VIEW,
  PORTAL_VIEW,
  ROLE_VIEW,
  TAG_SELECT,
  TAG_VIEW,
  USER_VIEW,
  canManageTags
} from "@/scopes"
import {
  selectCurrentUser,
  selectCurrentUserError,
  selectCurrentUserStatus
} from "@/slices/currentUser.ts"
import {Center, Group, Indicator, Loader, Text} from "@mantine/core"
import {
  IconMasksTheater,
  IconNews,
  IconTag,
  IconUsers,
  IconBookmark,
  IconClipboardList,
  IconDatabaseExport,
  IconBook2,
  IconHome,
  IconPresentation,
  IconFolder,
  IconMessages,
  IconMessageQuestion,
  IconNotebook,
  IconUsersGroup,
  IconApps
} from "@tabler/icons-react"
import {useSelector} from "react-redux"
import {Link, NavLink, useLocation} from "react-router-dom"

import {useGetVersionQuery} from "@/features/version/apiSlice"
import type {UserDetails} from "@/types.ts"
import {equalUUIDs} from "@/utils"
import {useTranslation} from "react-i18next"

/** Exact title of the Q&A folder under the portal library root. */
const QA_FOLDER_TITLE = "Спрашивали - Отвечаем"

function useNavActive(
  qaFolderId?: string | null,
  standsFolderId?: string | null,
  centerDocsFolderId?: string | null
) {
  const {pathname} = useLocation()
  const folderMatch = pathname.match(/^\/portal\/folder\/([^/]+)/)
  const folderId = folderMatch?.[1]
  // `data` keeps the previous folder while the next one loads, and also
  // after the query is skipped. That left the old section painted active.
  const {currentData: folder} = useGetFolderQuery(folderId ?? "", {
    skip: !folderId
  })
  const crumbsReady = Boolean(
    folderId && folder?.id && equalUUIDs(folder.id, folderId)
  )
  const crumbIds = crumbsReady ? (folder?.breadcrumb ?? []).map(([id]) => id) : []
  const inCrumb = (id?: string | null) =>
    Boolean(id && crumbIds.some(crumbId => equalUUIDs(crumbId, id)))
  const onExact = (id?: string | null) =>
    Boolean(id && folderId && equalUUIDs(folderId, id))
  const onQa = Boolean(qaFolderId && (onExact(qaFolderId) || inCrumb(qaFolderId)))
  const onStands = Boolean(
    standsFolderId && (onExact(standsFolderId) || inCrumb(standsFolderId))
  )
  const onCenterDocs = Boolean(
    centerDocsFolderId &&
      (onExact(centerDocsFolderId) || inCrumb(centerDocsFolderId))
  )
  return {
    home: pathname === "/portal",
    catalog:
      (pathname.startsWith("/portal/folder/") ||
        pathname === "/portal/folder") &&
      crumbsReady &&
      !onQa &&
      !onStands &&
      !onCenterDocs,
    stands: onStands,
    centerDocs: onCenterDocs,
    qa: onQa,
    citizenCategories:
      pathname === "/citizen-categories" ||
      pathname.startsWith("/citizen-categories/"),
    handbook: pathname === "/handbook" || pathname.startsWith("/handbook/"),
    services: pathname === "/services" || pathname.startsWith("/services/"),
    library: pathname === "/library" || pathname.startsWith("/library/"),
    feedback: pathname === "/feedback" || pathname.startsWith("/feedback/")
  }
}

function usePortalRootChild(title: string) {
  const user = useSelector(selectCurrentUser) as UserDetails | null
  const status = useSelector(selectCurrentUserStatus)
  const scopes = user?.scopes ?? []
  const canBrowse = status === "succeeded" && scopes.includes(PORTAL_VIEW)
  const {data: portalRoot} = useGetPortalRootQuery(undefined, {
    skip: !canBrowse
  })
  const {data: rootNodes} = useGetPortalNodesQuery(
    {parentId: portalRoot?.id ?? "", page_size: 500},
    {skip: !canBrowse || !portalRoot?.id}
  )
  return (
    (rootNodes?.items ?? []).find(
      row => row.ctype === "folder" && row.title === title
    ) ?? null
  )
}

function canOpenFeedbackInbox(user: UserDetails | null): boolean {
  if (!user) {
    return false
  }
  return user.is_superuser || (user.scopes ?? []).includes(FEEDBACK_MANAGE)
}

function NavBarFull() {
  const {t} = useTranslation()
  const {data, isLoading} = useGetVersionQuery()

  const user = useSelector(selectCurrentUser) as UserDetails
  const status = useSelector(selectCurrentUserStatus)
  const error = useSelector(selectCurrentUserError)
  const scopes = user?.scopes ?? []
  const {data: portalRoot} = useGetPortalRootQuery(undefined, {
    skip: status !== "succeeded" || !scopes.includes(PORTAL_VIEW)
  })
  const qaFolder = usePortalRootChild(QA_FOLDER_TITLE)
  const standsFolder = usePortalRootChild(STANDS_SECTION)
  const centerDocsFolder = usePortalRootChild(CENTER_DOCS_SECTION)
  const active = useNavActive(
    qaFolder?.id,
    standsFolder?.id,
    centerDocsFolder?.id
  )
  const catalogPath = portalRoot ? `/portal/folder/${portalRoot.id}` : "/portal"
  const qaPath = qaFolder ? `/portal/folder/${qaFolder.id}` : null
  const standsPath = standsFolder ? `/portal/folder/${standsFolder.id}` : null
  const centerDocsPath = centerDocsFolder
    ? `/portal/folder/${centerDocsFolder.id}`
    : null

  if (status == "loading" || isLoading) {
    return <>{t("common.loading")}</>
  }

  if (status == "failed") {
    return <>{error}</>
  }

  if (!user) {
    return <>{t("common.loading")}</>
  }

  return (
    <>
      <div className="navbar">
        {scopes.includes(PORTAL_VIEW) && (
          <Link to="/portal" className={active.home ? "active" : undefined}>
          <Group wrap="nowrap" gap="xs">
            <IconHome />
            {t("portal.home")}
          </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && portalRoot && (
          <Link
            to={catalogPath}
            className={active.catalog ? "active" : undefined}
          >
            <Group wrap="nowrap" gap="xs">
              <IconBook2 />
              {t("portal.catalog_nav")}
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && standsPath && (
          <Link to={standsPath} className={active.stands ? "active" : undefined}>
            <Group wrap="nowrap" gap="xs">
              <IconPresentation />
              {t("portal.stands_nav")}
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && centerDocsPath && (
          <Link
            to={centerDocsPath}
            className={active.centerDocs ? "active" : undefined}
          >
            <Group wrap="nowrap" gap="xs">
              <IconFolder />
              {t("portal.centerDocs_nav")}
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && qaPath && (
          <Link to={qaPath} className={active.qa ? "active" : undefined}>
            <Group wrap="nowrap" gap="xs">
              <IconMessageQuestion />
              {t("portal.qa_nav")}
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_FEED_VIEW) && (
          <NavLink to="/portal/feed" end>
            {NavLinkWithFeedback(t("portal.feed_nav"), <IconNews />)}
          </NavLink>
        )}
        <Link
          to="/citizen-categories"
          className={active.citizenCategories ? "active" : undefined}
        >
          <Group wrap="nowrap" gap="xs">
            <IconUsersGroup />
            {t("citizen_categories.nav")}
          </Group>
        </Link>
        <Link
          to="/handbook"
          className={active.handbook ? "active" : undefined}
        >
          <Group wrap="nowrap" gap="xs">
            <IconNotebook />
            {t("handbook.nav")}
          </Group>
        </Link>
        <Link
          to="/services"
          className={active.services ? "active" : undefined}
        >
          <Group wrap="nowrap" gap="xs">
            <IconApps />
            {t("services.nav")}
          </Group>
        </Link>
        {scopes.includes(NODE_VIEW) && (
          <Link
            to="/library/favorites"
            className={active.library ? "active" : undefined}
          >
            <Group wrap="nowrap" gap="xs">
              <IconBookmark />
              {t("library.nav")}
            </Group>
          </Link>
        )}
        {(scopes.includes(TAG_VIEW) ||
          scopes.includes(TAG_SELECT) ||
          canManageTags(scopes)) && (
          <NavLink to="/tags">
            {NavLinkWithFeedback(t("tags.name"), <IconTag />)}
          </NavLink>
        )}
        {scopes.includes(USER_VIEW) && (
          <NavLink to="/users">
            {NavLinkWithFeedback(t("users.name"), <IconUsers />)}
          </NavLink>
        )}
        {scopes.includes(ROLE_VIEW) && (
          <NavLink to="/roles">
            {NavLinkWithFeedback(t("roles.name"), <IconMasksTheater />)}
          </NavLink>
        )}
        {canOpenFeedbackInbox(user) && (
          <FeedbackInboxNav collapsed={false} />
        )}
        {user.is_superuser && (
          <>
            <NavLink to="/audit-log">
              {NavLinkWithFeedback(t("audit_log.nav"), <IconClipboardList />)}
            </NavLink>
            <NavLink to="/admin/backup">
              {NavLinkWithFeedback(t("backup.nav"), <IconDatabaseExport />)}
            </NavLink>
          </>
        )}
      </div>
      <Center className="navbar-bg-color">
        <Text size="sm" c="dimmed">
          {t("app.version")} {data && data?.version}
        </Text>
      </Center>
    </>
  )
}

function NavBarCollapsed() {
  const {t} = useTranslation()
  const {data, isLoading} = useGetVersionQuery()

  const user = useSelector(selectCurrentUser) as UserDetails
  const status = useSelector(selectCurrentUserStatus)
  const error = useSelector(selectCurrentUserError)
  const scopes = user?.scopes ?? []
  const {data: portalRoot} = useGetPortalRootQuery(undefined, {
    skip: status !== "succeeded" || !scopes.includes(PORTAL_VIEW)
  })
  const qaFolder = usePortalRootChild(QA_FOLDER_TITLE)
  const standsFolder = usePortalRootChild(STANDS_SECTION)
  const centerDocsFolder = usePortalRootChild(CENTER_DOCS_SECTION)
  const active = useNavActive(
    qaFolder?.id,
    standsFolder?.id,
    centerDocsFolder?.id
  )
  const catalogPath = portalRoot ? `/portal/folder/${portalRoot.id}` : "/portal"
  const qaPath = qaFolder ? `/portal/folder/${qaFolder.id}` : null
  const standsPath = standsFolder ? `/portal/folder/${standsFolder.id}` : null
  const centerDocsPath = centerDocsFolder
    ? `/portal/folder/${centerDocsFolder.id}`
    : null

  if (status == "loading" || isLoading) {
    return <>{t("common.loading")}</>
  }

  if (status == "failed") {
    return <>{error}</>
  }

  if (!user) {
    return <>{t("common.loading")}</>
  }

  return (
    <>
      <div className="navbar">
        {scopes.includes(PORTAL_VIEW) && (
          <Link to="/portal" className={active.home ? "active" : undefined}>
            <Group>
              <IconHome />
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && portalRoot && (
          <Link
            to={catalogPath}
            className={active.catalog ? "active" : undefined}
          >
            <Group>
              <IconBook2 />
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && standsPath && (
          <Link to={standsPath} className={active.stands ? "active" : undefined}>
            <Group>
              <IconPresentation />
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && centerDocsPath && (
          <Link
            to={centerDocsPath}
            className={active.centerDocs ? "active" : undefined}
          >
            <Group>
              <IconFolder />
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_VIEW) && qaPath && (
          <Link to={qaPath} className={active.qa ? "active" : undefined}>
            <Group>
              <IconMessageQuestion />
            </Group>
          </Link>
        )}
        {scopes.includes(PORTAL_FEED_VIEW) && (
          <NavLink to="/portal/feed" end>
            {NavLinkWithFeedbackShort(<IconNews />)}
          </NavLink>
        )}
        <Link
          to="/citizen-categories"
          className={active.citizenCategories ? "active" : undefined}
        >
          <Group wrap="nowrap" gap="xs">
            <IconUsersGroup />
          </Group>
        </Link>
        <Link
          to="/handbook"
          className={active.handbook ? "active" : undefined}
        >
          <Group>
            <IconNotebook />
          </Group>
        </Link>
        <Link
          to="/services"
          className={active.services ? "active" : undefined}
        >
          <Group>
            <IconApps />
          </Group>
        </Link>
        {scopes.includes(NODE_VIEW) && (
          <Link
            to="/library/favorites"
            className={active.library ? "active" : undefined}
          >
            <Group>
              <IconBookmark />
            </Group>
          </Link>
        )}
        {(scopes.includes(TAG_VIEW) ||
          scopes.includes(TAG_SELECT) ||
          canManageTags(scopes)) && (
          <NavLink to="/tags">{NavLinkWithFeedbackShort(<IconTag />)}</NavLink>
        )}
        {scopes.includes(USER_VIEW) && (
          <NavLink to="/users">
            {NavLinkWithFeedbackShort(<IconUsers />)}
          </NavLink>
        )}
        {scopes.includes(ROLE_VIEW) && (
          <NavLink to="/roles">
            {NavLinkWithFeedbackShort(<IconMasksTheater />)}
          </NavLink>
        )}
        {canOpenFeedbackInbox(user) && <FeedbackInboxNav collapsed />}
        {user.is_superuser && (
          <>
            <NavLink to="/audit-log">
              {NavLinkWithFeedbackShort(<IconClipboardList />)}
            </NavLink>
            <NavLink to="/admin/backup">
              {NavLinkWithFeedbackShort(<IconDatabaseExport />)}
            </NavLink>
          </>
        )}
      </div>
      <Center className="navbar-bg-color">
        <Text size="sm" c="dimmed">
          {data && data?.version}
        </Text>
      </Center>
    </>
  )
}

function NavBar() {
  const collapsed = useSelector(selectNavBarCollapsed)

  if (collapsed) {
    return <NavBarCollapsed />
  }

  return <NavBarFull />
}

function FeedbackInboxNav({collapsed}: {collapsed: boolean}) {
  const {t} = useTranslation()
  const active = useNavActive()
  const {data} = useGetFeedbackUnreadQuery(undefined, {
    pollingInterval: 15000
  })
  const unread = data?.inbox ?? 0
  const icon = (
    <Indicator disabled={unread <= 0} size={8} offset={2}>
      <IconMessages />
    </Indicator>
  )
  return (
    <Link
      to="/feedback"
      className={active.feedback ? "active" : undefined}
    >
      <Group wrap="nowrap" gap="xs">
        {icon}
        {collapsed ? null : t("feedback.inbox_nav")}
      </Group>
    </Link>
  )
}

type NavLinkState = {
  isActive: boolean
  isPending: boolean
}

type ResponsiveLink = ({isActive, isPending}: NavLinkState) => React.JSX.Element

function NavLinkWithFeedback(
  text: string,
  icon: React.JSX.Element
): ResponsiveLink {
  return ({isActive, isPending}) => {
    if (isActive) {
      return (
        <Group wrap="nowrap" gap="xs">
          {icon}
          {text}
        </Group>
      )
    }
    if (isPending) {
      return (
        <Group wrap="nowrap" gap="xs">
          {icon}
          {text}
          <Loader size={"sm"} />
        </Group>
      )
    }
    return (
      <Group wrap="nowrap" gap="xs">
        {icon}
        {text}
      </Group>
    )
  }
}

function NavLinkWithFeedbackShort(icon: React.JSX.Element): ResponsiveLink {
  return ({isActive, isPending}) => {
    if (isActive) {
      return <Group>{icon}</Group>
    }
    if (isPending) {
      return (
        <Group>
          <Loader size={"sm"} />
        </Group>
      )
    }
    return <Group>{icon}</Group>
  }
}

export default NavBar
