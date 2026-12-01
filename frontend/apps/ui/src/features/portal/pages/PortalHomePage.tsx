import {openNotificationsMenu} from "@/components/Header/notificationsMenuControl"
import classes from "@/features/portal/homePage.module.css"
import {
  useGetLibraryFavoritesQuery,
  useGetLibraryNotificationsQuery,
  useMarkLibraryNotificationReadMutation
} from "@/features/library/libraryApiSlice"
import {libraryItemHref, libraryItemKey} from "@/features/library/libraryItem"
import {
  useGetHandbookArticlesQuery,
  useGetHandbookFoldersQuery
} from "@/features/handbook/handbookApiSlice"
import {useGetCitizenCategoriesQuery} from "@/features/citizen_categories/citizenCategoriesApiSlice"
import {
  useGetPortalFeedQuery,
  useGetPortalNodesQuery,
  useGetPortalRootQuery,
  type PortalNewsItem
} from "@/features/portal/portalApiSlice"
import {makePortalDocumentNavState} from "@/features/portal/portalNavState"
import {
  NODE_VIEW,
  PORTAL_FEED_VIEW,
  PORTAL_VIEW,
  USER_ME
} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"
import type {UserDetails} from "@/types"
import {drop_extension, formatNodeDisplayTitle} from "@/utils"
import {formatApiDateTimeCompact} from "@/utils/formatDateTime"
import {Loader, Pagination, Text} from "@mantine/core"
import {
  IconApps,
  IconBell,
  IconBookmark,
  IconFolder,
  IconNews,
  IconNotebook,
  IconSearch,
  IconStar,
  IconUsersGroup
} from "@tabler/icons-react"
import {useMemo, useState} from "react"
import {useSelector} from "react-redux"
import {Link} from "react-router-dom"
import {useTranslation} from "react-i18next"

const NEWS_PREVIEW = 3
const BLOCK_PAGE_SIZE = 6
const ALERTS_PREVIEW = 4

function isMspFolderTitle(title: string): boolean {
  const n = title.toLowerCase()
  return n.includes("мер") || n.includes("поддержк") || n.includes("мсп")
}

type HandbookEntry =
  | {
      kind: "folder"
      id: string
      title: string
      count: number
    }
  | {
      kind: "item"
      id: string
      title: string
      updated_at: string
    }

function usePaged<T>(items: T[], pageSize: number) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(items.length / pageSize))
  const current = Math.min(page, pages)
  const slice = items.slice((current - 1) * pageSize, current * pageSize)
  return {page: current, pages, slice, setPage}
}

type AlertView = {
  id: string
  title: string
  meta: string
  href: string
  unread: boolean
}

export default function PortalHomePage() {
  const {t} = useTranslation()
  const user = useSelector(selectCurrentUser) as UserDetails | null
  const scopes = user?.scopes ?? []
  const canBrowsePortal = scopes.includes(PORTAL_VIEW)
  const canViewFeed = scopes.includes(PORTAL_FEED_VIEW)
  const canViewFavorites = scopes.includes(NODE_VIEW)
  const canViewAlerts = scopes.includes(USER_ME)

  const {data: portalRoot, isLoading: rootLoading} = useGetPortalRootQuery(
    undefined,
    {skip: !canBrowsePortal}
  )

  const {data: rootNodes} = useGetPortalNodesQuery(
    {parentId: portalRoot?.id ?? "", page_size: 100},
    {skip: !canBrowsePortal || !portalRoot?.id}
  )

  const {data: feed} = useGetPortalFeedQuery(
    {page: 1, page_size: NEWS_PREVIEW, section: "active"},
    {skip: !canViewFeed}
  )

  const {data: favorites} = useGetLibraryFavoritesQuery(undefined, {
    skip: !canViewFavorites
  })
  const {data: handbook} = useGetHandbookArticlesQuery()
  const {data: handbookFolders} = useGetHandbookFoldersQuery()
  const {data: citizenCategories} = useGetCitizenCategoriesQuery()

  const {data: alerts} = useGetLibraryNotificationsQuery(50, {
    skip: !canViewAlerts
  })
  const [markAlertRead] = useMarkLibraryNotificationReadMutation()

  const documentNavState = useMemo(
    () => (portalRoot ? makePortalDocumentNavState(portalRoot) : null),
    [portalRoot]
  )

  const catalogPath = portalRoot ? `/portal/folder/${portalRoot.id}` : "/portal"
  const mspFolder = (rootNodes?.items ?? []).find(
    row => row.ctype === "folder" && isMspFolderTitle(row.title)
  )
  const mspPath = mspFolder ? `/portal/folder/${mspFolder.id}` : catalogPath

  const newsItems = feed?.items ?? []

  const handbookEntries = useMemo<HandbookEntry[]>(() => {
    const articles = handbook ?? []
    const folders = [...(handbookFolders ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title)
    )
    const counts = new Map<string, number>()
    for (const article of articles) {
      if (!article.folder_id) {
        continue
      }
      counts.set(article.folder_id, (counts.get(article.folder_id) ?? 0) + 1)
    }
    const folderRows: HandbookEntry[] = folders.map(folder => ({
      kind: "folder",
      id: folder.id,
      title: folder.title,
      count: counts.get(folder.id) ?? 0
    }))
    const itemRows: HandbookEntry[] = [...articles]
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(article => ({
        kind: "item",
        id: article.id,
        title: article.title,
        updated_at: article.updated_at
      }))
    return [...folderRows, ...itemRows]
  }, [handbook, handbookFolders])

  const handbookPage = usePaged(handbookEntries, BLOCK_PAGE_SIZE)

  const categoryRows = useMemo(
    () =>
      [...(citizenCategories ?? [])].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {sensitivity: "base"})
      ),
    [citizenCategories]
  )
  const categoryPage = usePaged(categoryRows, BLOCK_PAGE_SIZE)

  const favoriteRows = useMemo(
    () => (favorites ?? []).filter(row => !row.in_trash),
    [favorites]
  )
  const favoritePage = usePaged(favoriteRows, BLOCK_PAGE_SIZE)

  const alertRows = useMemo<AlertView[]>(() => {
    const rows = (alerts ?? []).filter(n => n.kind !== "ocr_completed")
    return rows.slice(0, ALERTS_PREVIEW).map(n => {
      let title = n.kind
      let meta = formatApiDateTimeCompact(n.created_at)
      let href = "/library/favorites"
      if (n.kind === "portal_feed_published") {
        title = t("library.notification.portal_feed_published.title")
        href = "/portal/feed"
        try {
          const parsed = n.payload ? JSON.parse(n.payload) : {}
          const newsTitle = String(parsed.title ?? "").trim()
          const author = String(parsed.author_username ?? "").trim()
          const when = formatApiDateTimeCompact(n.created_at)
          meta = [newsTitle, author, when].filter(Boolean).join(" · ")
        } catch {
          meta = formatApiDateTimeCompact(n.created_at)
        }
      }
      if (n.kind === "feedback_wish") {
        title = t("library.notification.feedback_wish.title")
        try {
          const parsed = n.payload ? JSON.parse(n.payload) : {}
          const subject = String(parsed.subject ?? "").trim()
          const username = String(parsed.username ?? "").trim()
          const wishId = String(parsed.wish_id ?? "").trim()
          href = wishId ? `/feedback?wish=${wishId}` : "/feedback?tab=wishes"
          meta = [username, subject, formatApiDateTimeCompact(n.created_at)]
            .filter(Boolean)
            .join(" · ")
        } catch {
          href = "/feedback?tab=wishes"
          meta = formatApiDateTimeCompact(n.created_at)
        }
      }
      if (n.kind === "feedback_message") {
        title = t("library.notification.feedback_message.title")
        try {
          const parsed = n.payload ? JSON.parse(n.payload) : {}
          const preview = String(parsed.preview ?? "").trim()
          const username = String(parsed.username ?? "").trim()
          const fromStaff = Boolean(parsed.from_staff)
          const threadId = String(parsed.thread_id ?? "").trim()
          href = fromStaff
            ? "/portal?feedback=1"
            : threadId
              ? `/feedback?thread=${threadId}`
              : "/feedback"
          meta = [fromStaff ? "" : username, preview, formatApiDateTimeCompact(n.created_at)]
            .filter(Boolean)
            .join(" · ")
        } catch {
          href = "/portal?feedback=1"
          meta = formatApiDateTimeCompact(n.created_at)
        }
      }
      return {
        id: n.id,
        title,
        meta,
        href,
        unread: !n.read_at
      }
    })
  }, [alerts, t])

  const unreadCount =
    (alerts ?? []).filter(n => !n.read_at && n.kind !== "ocr_completed").length

  if (canBrowsePortal && rootLoading) {
    return <Loader />
  }

  return (
    <div className={classes.page}>
      <div className={classes.scroll} style={{padding: "16px 20px 28px"}}>
        <div className={classes.head}>
          <h1>{t("portal.home")}</h1>
        </div>

        <div className={classes.jumps}>
          {canBrowsePortal ? (
            <Link className={classes.jump} to={mspPath}>
              <span className={classes.mark}>
                <IconFolder size={18} stroke={1.8} />
              </span>
              <span>
                <span className={classes.jumpTitle}>
                  {t("home.jump_msp")}
                </span>
                <span className={classes.jumpSub}>
                  {t("portal.catalog_nav")}
                </span>
              </span>
            </Link>
          ) : null}
          <Link className={classes.jump} to="/citizen-categories">
            <span className={classes.mark}>
              <IconUsersGroup size={18} stroke={1.8} />
            </span>
            <span>
              <span className={classes.jumpTitle}>
                {t("home.jump_categories")}
              </span>
              <span className={classes.jumpSub}>
                {t("citizen_categories.nav")}
              </span>
            </span>
          </Link>
          <Link className={classes.jump} to="/search?advanced=1">
            <span className={classes.mark}>
              <IconSearch size={18} stroke={1.8} />
            </span>
            <span>
              <span className={classes.jumpTitle}>{t("home.jump_search")}</span>
              <span className={classes.jumpSub}>
                {t("home.jump_search_sub")}
              </span>
            </span>
          </Link>
          <Link className={classes.jump} to="/services">
            <span className={classes.mark}>
              <IconApps size={18} stroke={1.8} />
            </span>
            <span>
              <span className={classes.jumpTitle}>
                {t("services.nav")}
              </span>
            </span>
          </Link>
        </div>

        <div className={classes.cols}>
          <section className={classes.card}>
            <div className={classes.cardHead}>
              <h2>
                <IconNews size={20} stroke={1.8} />
                {t("portal.feed_title")}
              </h2>
              {canViewFeed ? (
                <Link className={classes.more} to="/portal/feed">
                  {t("home.news_all")}
                </Link>
              ) : null}
            </div>
            {!canViewFeed ? (
              <div className={classes.empty}>{t("portal.feed_forbidden")}</div>
            ) : newsItems.length === 0 ? (
              <div className={classes.empty}>{t("portal.feed_empty")}</div>
            ) : (
              <div>
                {newsItems.map(item => (
                  <NewsPreview
                    key={item.id}
                    item={item}
                    documentNavState={documentNavState}
                  />
                ))}
              </div>
            )}
            {canViewAlerts ? (
              <div aria-label={t("home.alerts")}>
                <div className={classes.sectionHead}>
                  <h2>
                    <IconBell size={18} stroke={1.8} />
                    {t("home.alerts")}
                    {unreadCount > 0 ? (
                      <span className={classes.badge}>
                        {t("home.alerts_badge", {count: unreadCount})}
                      </span>
                    ) : null}
                  </h2>
                  <button
                    type="button"
                    className={classes.more}
                    onClick={() => openNotificationsMenu()}
                  >
                    {t("home.alerts_all")}
                  </button>
                </div>
                {alertRows.length === 0 ? (
                  <div className={classes.empty}>
                    {t("library.empty_notifications")}
                  </div>
                ) : (
                  alertRows.map(row => (
                    <Link
                      key={row.id}
                      className={classes.alert}
                      to={row.href}
                      onClick={() => {
                        if (row.unread) {
                          void markAlertRead(row.id)
                        }
                      }}
                    >
                      <span
                        className={row.unread ? classes.dot : classes.dotRead}
                      />
                      <span>
                        <span className={classes.alertTitle}>{row.title}</span>
                        <span className={classes.alertMeta}>{row.meta}</span>
                      </span>
                    </Link>
                  ))
                )}
              </div>
            ) : null}
          </section>

          <section className={classes.card}>
            <div className={classes.cardHead}>
              <h2>
                <IconNotebook size={20} stroke={1.8} />
                {t("handbook.title")}
              </h2>
              <Link className={classes.more} to="/handbook">
                {t("home.handbook_open")}
              </Link>
            </div>
            {handbookEntries.length === 0 ? (
              <div className={classes.handbookBody} />
            ) : (
              <>
                {handbookPage.slice.map(entry =>
                  entry.kind === "folder" ? (
                    <Link
                      key={`folder-${entry.id}`}
                      className={classes.row}
                      to={`/handbook#folder-${entry.id}`}
                    >
                      <IconFolder
                        className={classes.folderIcon}
                        size={18}
                        stroke={1.8}
                      />
                      <span className={classes.grow}>
                        {entry.title}
                        <span className={classes.sub}>
                          {t("handbook.folder_label")}
                          {" · "}
                          {entry.count}
                        </span>
                      </span>
                    </Link>
                  ) : (
                    <Link
                      key={entry.id}
                      className={classes.row}
                      to={`/handbook/${entry.id}`}
                    >
                      <span className={classes.grow}>
                        {entry.title}
                        <span className={classes.sub}>
                          {formatApiDateTimeCompact(entry.updated_at)}
                        </span>
                      </span>
                    </Link>
                  )
                )}
                <BlockPager
                  page={handbookPage.page}
                  pages={handbookPage.pages}
                  onChange={handbookPage.setPage}
                />
              </>
            )}
          </section>

          <div className={classes.stack}>
            <section className={classes.card}>
              <div className={classes.cardHead}>
                <h2>
                  <IconUsersGroup size={20} stroke={1.8} />
                  {t("citizen_categories.nav")}
                </h2>
                <Link className={classes.more} to="/citizen-categories">
                  {t("home.categories_all")}
                </Link>
              </div>
              {categoryRows.length === 0 ? (
                <div className={classes.empty}>
                  {t("citizen_categories.empty")}
                </div>
              ) : (
                <>
                  {categoryPage.slice.map(cat => (
                    <Link
                      key={cat.id}
                      className={classes.row}
                      to={`/citizen-categories/${cat.id}`}
                    >
                      <IconUsersGroup
                        className={classes.catIcon}
                        size={18}
                        stroke={1.8}
                      />
                      <span className={classes.grow}>
                        {cat.name}
                        <span className={classes.sub}>
                          {t("citizen_categories.folder_count", {
                            count: cat.folder_count
                          })}
                        </span>
                      </span>
                    </Link>
                  ))}
                  <BlockPager
                    page={categoryPage.page}
                    pages={categoryPage.pages}
                    onChange={categoryPage.setPage}
                  />
                </>
              )}
            </section>

            {canViewFavorites ? (
              <section className={classes.card}>
                <div className={classes.cardHead}>
                  <h2>
                    <IconBookmark size={20} stroke={1.8} />
                    {t("home.favorites")}
                  </h2>
                  <Link className={classes.more} to="/library/favorites">
                    {t("home.favorites_all")}
                  </Link>
                </div>
                {favoriteRows.length === 0 ? (
                  <div className={classes.empty}>
                    {t("library.empty_favorites")}
                  </div>
                ) : (
                  <>
                    {favoritePage.slice.map(row => (
                      <Link
                        key={libraryItemKey(row)}
                        className={classes.row}
                        to={libraryItemHref(row)}
                      >
                        <IconStar className={classes.star} size={18} fill="currentColor" />
                        <span className={classes.grow}>
                          {formatNodeDisplayTitle(row.title, row.ctype)}
                          <span className={classes.sub}>
                            {row.ctype === "msp_section"
                              ? t("library.ctype_msp_section")
                              : row.ctype === "folder"
                                ? t("portal.type_folder")
                                : t("portal.type_document")}
                          </span>
                        </span>
                      </Link>
                    ))}
                    <BlockPager
                      page={favoritePage.page}
                      pages={favoritePage.pages}
                      onChange={favoritePage.setPage}
                    />
                  </>
                )}
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function BlockPager({
  page,
  pages,
  onChange
}: {
  page: number
  pages: number
  onChange: (page: number) => void
}) {
  if (pages <= 1) {
    return null
  }
  return (
    <div className={classes.pager}>
      <Pagination
        size="sm"
        value={page}
        total={pages}
        onChange={onChange}
      />
    </div>
  )
}

function NewsPreview({
  item,
  documentNavState
}: {
  item: PortalNewsItem
  documentNavState: ReturnType<typeof makePortalDocumentNavState> | null
}) {
  const {t} = useTranslation()
  const attachment = (item.attachments ?? [])[0]
  const author = item.author_username
    ? ` · ${t("portal.feed_author")}: ${item.author_username}`
    : ""

  return (
    <article className={classes.newsArticle}>
      <h3>{item.title}</h3>
      <div className={classes.meta}>
        {item.is_pinned ? `${t("portal.news_pinned")} · ` : null}
        {item.category ? `${item.category} · ` : null}
        {formatApiDateTimeCompact(item.created_at)}
        {author}
      </div>
      {item.body ? (
        <Text className={classes.newsBody} lineClamp={3}>
          {item.body}
        </Text>
      ) : null}
      {attachment ? (
        documentNavState ? (
          <Link
            className={classes.clip}
            to={`/document/${attachment.node_id}`}
            state={documentNavState}
          >
            {drop_extension(attachment.title)}
          </Link>
        ) : (
          <span className={classes.clip}>
            {drop_extension(attachment.title)}
          </span>
        )
      ) : null}
    </article>
  )
}
