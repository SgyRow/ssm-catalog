import {openNotificationsMenu} from "@/components/Header/notificationsMenuControl"
import classes from "@/features/portal/homePage.module.css"
import {BLOCK_CATALOG} from "@/features/portal/home/homeCatalog"
import type {BlockId} from "@/features/portal/home/homeLayout"
import {nodeHref, type HomeTargets} from "@/features/portal/home/homeTargets"
import {
  useGetHandbookArticlesQuery,
  useGetHandbookFoldersQuery
} from "@/features/handbook/handbookApiSlice"
import {useGetCitizenCategoriesQuery} from "@/features/citizen_categories/citizenCategoriesApiSlice"
import {
  useGetLibraryFavoritesQuery,
  useGetLibraryNotificationsQuery,
  useGetLibraryRecentQuery,
  useGetLibraryWatchedQuery,
  useMarkLibraryNotificationReadMutation
} from "@/features/library/libraryApiSlice"
import {libraryItemHref, libraryItemKey} from "@/features/library/libraryItem"
import {
  newsAttachmentLabel,
  newsAttachmentPath
} from "@/features/portal/newsAttachment"
import {
  useGetPortalFeedQuery,
  useGetPortalNodesQuery,
  type PortalNewsItem
} from "@/features/portal/portalApiSlice"
import {useGetExternalServicesQuery} from "@/features/services/servicesApiSlice"
import {useGetTagsQuery} from "@/features/tags/apiSlice"
import {
  useGetFeedbackThreadsQuery,
  useGetFeedbackWishesQuery
} from "@/features/feedback/feedbackApiSlice"
import {formatNodeDisplayTitle} from "@/utils"
import {formatApiDateTimeCompact} from "@/utils/formatDateTime"
import {Button, Pagination, Text, TextInput} from "@mantine/core"
import {
  IconBookmark,
  IconFolder,
  IconStar,
  IconUsersGroup
} from "@tabler/icons-react"
import {
  isValidElement,
  type FormEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react"
import {Link, useNavigate} from "react-router-dom"
import {useTranslation} from "react-i18next"

const NEWS_FETCH = 48
const PAGER_HEIGHT = 48

function sameStarts(left: number[], right: number[]) {
  if (left.length !== right.length) {
    return false
  }
  return left.every((value, index) => value === right[index])
}

function markItem(node: ReactNode): ReactNode {
  const key = isValidElement(node) ? node.key : null
  return (
    <div data-home-item="" key={key}>
      {node}
    </div>
  )
}

function FittedList<T>({
  items,
  renderItem,
  empty,
  prefix
}: {
  items: T[]
  renderItem: (item: T) => ReactNode
  empty: ReactNode
  prefix?: ReactNode
}) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(1)
  const [starts, setStarts] = useState<number[]>([0])

  useLayoutEffect(() => {
    const body = bodyRef.current
    const measure = measureRef.current
    const card = body?.parentElement
    if (!body || !measure || !card) {
      return
    }
    const head = card.firstElementChild as HTMLElement | null
    const fixedHeight = [
      ...body.querySelectorAll<HTMLElement>(":scope > [data-home-fixed]")
    ].reduce((sum, node) => sum + node.offsetHeight, 0)
    const nodes = [
      ...measure.querySelectorAll<HTMLElement>(":scope > [data-home-item]")
    ]
    const pack = (available: number) => {
      const next = [0]
      if (nodes.length === 0 || available <= 0) {
        return next
      }
      let used = 0
      for (let index = 0; index < nodes.length; index += 1) {
        const height = nodes[index].offsetHeight
        const pageStart = next[next.length - 1]
        if (index > pageStart && used + height > available) {
          next.push(index)
          used = height
        } else {
          used += height
        }
      }
      return next
    }
    const full = card.clientHeight - (head?.offsetHeight ?? 0) - fixedHeight
    let next = pack(full)
    if (next.length > 1) {
      next = pack(full - PAGER_HEIGHT)
    }
    setStarts(prev => (sameStarts(prev, next) ? prev : next))
  })

  const pageCount = Math.max(1, starts.length)
  const current = Math.min(page, pageCount)
  const start = starts[current - 1] ?? 0
  const end = starts[current] ?? items.length

  return (
    <>
      <div className={classes.cardBody} ref={bodyRef}>
        <div className={classes.measure} ref={measureRef} aria-hidden="true" inert>
          {items.map(item => markItem(renderItem(item)))}
        </div>
        {prefix ? <div data-home-fixed="">{prefix}</div> : null}
        {items.length === 0
          ? empty
          : items.slice(start, end).map(item => markItem(renderItem(item)))}
      </div>
      <BlockPager page={current} pages={pageCount} onChange={setPage} />
    </>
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
      <Pagination size="sm" value={page} total={pages} onChange={onChange} />
    </div>
  )
}

export function HomeBlock({id, targets}: {id: BlockId; targets: HomeTargets}) {
  switch (id) {
    case "news":
      return <NewsBlock targets={targets} />
    case "alerts":
      return <AlertsBlock />
    case "handbook":
      return <HandbookBlock />
    case "categories":
      return <CategoriesBlock />
    case "favorites":
      return <FavoritesBlock />
    case "services":
      return <ServicesBlock />
    case "search":
      return <SearchBlock />
    case "stands":
      return (
        <FolderBlock
          id="stands"
          parentId={targets.standsId}
          moreTo={targets.standsPath}
          targets={targets}
        />
      )
    case "qa":
      return (
        <FolderBlock
          id="qa"
          parentId={targets.qaId}
          moreTo={targets.qaPath}
          targets={targets}
        />
      )
    case "catalog":
      return (
        <FolderBlock
          id="catalog"
          parentId={targets.catalogId}
          moreTo={targets.catalogPath}
          targets={targets}
          foldersOnly
        />
      )
    case "recent":
      return <RecentBlock />
    case "watched":
      return <WatchedBlock />
    case "tags":
      return <TagsBlock />
    case "feedback":
      return <FeedbackBlock />
    default:
      return null
  }
}

function HomeCard({
  id,
  moreTo,
  moreOnClick,
  footer,
  plain = false,
  children
}: {
  id: BlockId
  moreTo?: string | null
  moreOnClick?: () => void
  footer?: ReactNode
  plain?: boolean
  children: ReactNode
}) {
  const {t} = useTranslation()
  const meta = BLOCK_CATALOG[id]
  const Icon = meta.icon
  const more = t("home.news_all")
  return (
    <section className={classes.card} data-home-block={id}>
      <div className={classes.cardHead}>
        <h2>
          <Icon size={20} stroke={1.8} />
          {t(meta.titleKey)}
        </h2>
        {moreTo ? (
          <Link className={classes.more} to={moreTo}>
            {more}
          </Link>
        ) : moreOnClick ? (
          <button type="button" className={classes.more} onClick={moreOnClick}>
            {more}
          </button>
        ) : null}
      </div>
      {plain ? children : <div className={classes.cardBody}>{children}</div>}
      {footer}
    </section>
  )
}

function NewsBlock({targets}: {targets: HomeTargets}) {
  const {t} = useTranslation()
  const {data: feed} = useGetPortalFeedQuery({
    page: 1,
    page_size: NEWS_FETCH,
    section: "active"
  })
  const items = feed?.items ?? []
  return (
    <HomeCard id="news" moreTo="/portal/feed" plain>
      <FittedList
        items={items}
        empty={<div className={classes.empty}>{t("portal.feed_empty")}</div>}
        renderItem={item => (
          <NewsPreview
            key={item.id}
            item={item}
            documentNavState={targets.documentNavState}
          />
        )}
      />
    </HomeCard>
  )
}

function NewsPreview({
  item,
  documentNavState
}: {
  item: PortalNewsItem
  documentNavState: HomeTargets["documentNavState"]
}) {
  const {t} = useTranslation()
  const attachment = (item.attachments ?? [])[0]
  const attachmentHref = attachment ? newsAttachmentPath(attachment) : null
  const attachmentLabel = attachment ? newsAttachmentLabel(attachment) : ""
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
      {attachment && attachmentHref && (attachment.handbook_article_id || documentNavState) ? (
        <Link
          className={classes.clip}
          to={attachmentHref}
          state={attachment.node_id ? documentNavState : undefined}
        >
          {attachmentLabel}
        </Link>
      ) : attachment ? (
        <span className={classes.clip}>{attachmentLabel}</span>
      ) : null}
    </article>
  )
}

function AlertsBlock() {
  const {t} = useTranslation()
  const {data: alerts} = useGetLibraryNotificationsQuery(50)
  const [markAlertRead] = useMarkLibraryNotificationReadMutation()
  const rows = useMemo(() => {
    return (alerts ?? [])
      .filter(n => n.kind !== "ocr_completed")
      .map(n => {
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
            meta = [newsTitle, author, formatApiDateTimeCompact(n.created_at)]
              .filter(Boolean)
              .join(" · ")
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
        return {id: n.id, title, meta, href, unread: !n.read_at}
      })
  }, [alerts, t])
  const unreadCount = rows.filter(row => row.unread).length
  return (
    <HomeCard id="alerts" moreOnClick={() => openNotificationsMenu()} plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("library.empty_notifications")}</div>}
        prefix={
          unreadCount > 0 ? (
            <div className={classes.alertBanner}>
              <span className={classes.badge}>
                {t("home.alerts_badge", {count: unreadCount})}
              </span>
            </div>
          ) : null
        }
        renderItem={row => (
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
            <span className={row.unread ? classes.dot : classes.dotRead} />
            <span>
              <span className={classes.alertTitle}>{row.title}</span>
              <span className={classes.alertMeta}>{row.meta}</span>
            </span>
          </Link>
        )}
      />
    </HomeCard>
  )
}

function HandbookBlock() {
  const {t} = useTranslation()
  const {data: handbook} = useGetHandbookArticlesQuery()
  const {data: handbookFolders} = useGetHandbookFoldersQuery()
  const entries = useMemo(() => {
    const articles = handbook ?? []
    const folders = [...(handbookFolders ?? [])].sort(
      (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title)
    )
    const folderIds = new Set(folders.map(folder => folder.id))
    const counts = new Map<string, number>()
    for (const article of articles) {
      if (!article.folder_id || !folderIds.has(article.folder_id)) {
        continue
      }
      counts.set(article.folder_id, (counts.get(article.folder_id) ?? 0) + 1)
    }
    const loose = articles.filter(
      article => !article.folder_id || !folderIds.has(article.folder_id)
    )
    return [
      ...folders.map(folder => ({
        kind: "folder" as const,
        id: folder.id,
        title: folder.title,
        count: counts.get(folder.id) ?? 0
      })),
      ...[...loose]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map(article => ({
          kind: "item" as const,
          id: article.id,
          title: article.title,
          updated_at: article.updated_at
        }))
    ]
  }, [handbook, handbookFolders])
  return (
    <HomeCard id="handbook" moreTo="/handbook" plain>
      <FittedList
        items={entries}
        empty={<div className={classes.empty}>{t("handbook.empty")}</div>}
        renderItem={entry =>
          entry.kind === "folder" ? (
            <Link
              key={`folder-${entry.id}`}
              className={classes.row}
              to={`/handbook#folder-${entry.id}`}
            >
              <IconFolder className={classes.folderIcon} size={18} stroke={1.8} />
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
            <Link key={entry.id} className={classes.row} to={`/handbook/${entry.id}`}>
              <span className={classes.grow}>
                {entry.title}
                <span className={classes.sub}>
                  {formatApiDateTimeCompact(entry.updated_at)}
                </span>
              </span>
            </Link>
          )
        }
      />
    </HomeCard>
  )
}

function CategoriesBlock() {
  const {t} = useTranslation()
  const {data: citizenCategories} = useGetCitizenCategoriesQuery()
  const rows = useMemo(
    () =>
      [...(citizenCategories ?? [])].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {sensitivity: "base"})
      ),
    [citizenCategories]
  )
  return (
    <HomeCard id="categories" moreTo="/citizen-categories" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("citizen_categories.empty")}</div>}
        renderItem={cat => (
          <Link key={cat.id} className={classes.row} to={`/citizen-categories/${cat.id}`}>
            <IconUsersGroup className={classes.catIcon} size={18} stroke={1.8} />
            <span className={classes.grow}>
              {cat.name}
              <span className={classes.sub}>
                {t("citizen_categories.folder_count", {count: cat.folder_count})}
              </span>
            </span>
          </Link>
        )}
      />
    </HomeCard>
  )
}

function FavoritesBlock() {
  const {t} = useTranslation()
  const {data: favorites} = useGetLibraryFavoritesQuery()
  const rows = (favorites ?? []).filter(row => !row.in_trash)
  return (
    <HomeCard id="favorites" moreTo="/library/favorites" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("library.empty_favorites")}</div>}
        renderItem={row => (
          <Link key={libraryItemKey(row)} className={classes.row} to={libraryItemHref(row)}>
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
        )}
      />
    </HomeCard>
  )
}

function ServicesBlock() {
  const {t} = useTranslation()
  const {data} = useGetExternalServicesQuery()
  const rows = [...(data ?? [])].sort((a, b) => a.sort_index - b.sort_index)
  return (
    <HomeCard id="services" moreTo="/services" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("services.empty")}</div>}
        renderItem={row => (
          <a
            key={row.id}
            className={classes.row}
            href={row.url}
            target="_blank"
            rel="noreferrer"
          >
            <span className={classes.grow}>
              {row.title}
              <span className={classes.sub}>{row.url}</span>
            </span>
          </a>
        )}
      />
    </HomeCard>
  )
}

function SearchBlock() {
  const {t} = useTranslation()
  const navigate = useNavigate()
  const [query, setQuery] = useState("")
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const q = query.trim()
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : "/search?advanced=1")
  }
  return (
    <HomeCard id="search" moreTo="/search?advanced=1">
      <form className={classes.searchForm} onSubmit={submit}>
        <p className={classes.searchHint}>{t("home.block.search_hint")}</p>
        <TextInput
          value={query}
          onChange={event => setQuery(event.currentTarget.value)}
          placeholder={t("search.filter.name")}
          aria-label={t("search.filter.name")}
        />
        <Button type="submit">{t("search.advanced_submit")}</Button>
      </form>
    </HomeCard>
  )
}

function FolderBlock({
  id,
  parentId,
  moreTo,
  targets,
  foldersOnly = false
}: {
  id: BlockId
  parentId: string | null
  moreTo: string | null
  targets: HomeTargets
  foldersOnly?: boolean
}) {
  const {t} = useTranslation()
  const {data} = useGetPortalNodesQuery(
    {parentId: parentId ?? "", page_size: 100},
    {skip: !parentId}
  )
  const rows = (data?.items ?? []).filter(row => !foldersOnly || row.ctype === "folder")
  return (
    <HomeCard id={id} moreTo={moreTo} plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("home.block.empty_folder")}</div>}
        renderItem={row => (
          <Link
            key={row.id}
            className={classes.row}
            to={nodeHref(row)}
            state={row.ctype === "folder" ? undefined : targets.documentNavState}
          >
            {row.ctype === "folder" ? (
              <IconFolder className={classes.folderIcon} size={18} stroke={1.8} />
            ) : (
              <IconBookmark className={classes.catIcon} size={18} stroke={1.8} />
            )}
            <span className={classes.grow}>
              {formatNodeDisplayTitle(row.title, row.ctype)}
              <span className={classes.sub}>
                {row.ctype === "folder"
                  ? t("portal.type_folder")
                  : t("portal.type_document")}
              </span>
            </span>
          </Link>
        )}
      />
    </HomeCard>
  )
}

function RecentBlock() {
  const {t} = useTranslation()
  const {data} = useGetLibraryRecentQuery()
  const rows = (data ?? []).filter(row => !row.in_trash)
  return (
    <HomeCard id="recent" moreTo="/library/recent" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("library.empty_recent")}</div>}
        renderItem={row => (
          <Link
            key={`${row.node_id}-${row.viewed_at}`}
            className={classes.row}
            to={row.ctype === "folder" ? `/folder/${row.node_id}` : `/document/${row.node_id}`}
          >
            <span className={classes.grow}>
              {formatNodeDisplayTitle(row.title, row.ctype)}
              <span className={classes.sub}>{formatApiDateTimeCompact(row.viewed_at)}</span>
            </span>
          </Link>
        )}
      />
    </HomeCard>
  )
}

function WatchedBlock() {
  const {t} = useTranslation()
  const {data} = useGetLibraryWatchedQuery()
  const rows = (data ?? []).filter(row => !row.in_trash)
  return (
    <HomeCard id="watched" moreTo="/library/watched" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("library.empty_watched")}</div>}
        renderItem={row => (
          <Link key={libraryItemKey(row)} className={classes.row} to={libraryItemHref(row)}>
            <IconStar className={classes.star} size={18} stroke={1.8} />
            <span className={classes.grow}>
              {formatNodeDisplayTitle(row.title, row.ctype)}
              <span className={classes.sub}>
                {row.ctype === "folder"
                  ? t("portal.type_folder")
                  : t("portal.type_document")}
              </span>
            </span>
          </Link>
        )}
      />
    </HomeCard>
  )
}

function TagsBlock() {
  const {t} = useTranslation()
  const {data} = useGetTagsQuery(undefined)
  const rows = [...(data ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {sensitivity: "base"})
  )
  return (
    <HomeCard id="tags" moreTo="/tags" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("tags.list.empty")}</div>}
        renderItem={tag => (
          <Link key={tag.id} className={classes.row} to={`/tags/${tag.id}`}>
            <span
              className={classes.swatch}
              style={{background: tag.bg_color, color: tag.fg_color}}
            >
              {tag.name.slice(0, 1)}
            </span>
            <span className={classes.grow}>
              {tag.name}
              {tag.description ? <span className={classes.sub}>{tag.description}</span> : null}
            </span>
          </Link>
        )}
      />
    </HomeCard>
  )
}

function FeedbackBlock() {
  const {t} = useTranslation()
  const {data: threads} = useGetFeedbackThreadsQuery()
  const {data: wishes} = useGetFeedbackWishesQuery()
  const chats = (threads ?? []).filter(row => !row.archived_at)
  const wishRows = (wishes ?? []).filter(row => !row.archived_at)
  const rows = [
    ...chats.map(row => ({kind: "chat" as const, row})),
    ...wishRows.map(row => ({kind: "wish" as const, row}))
  ]
  return (
    <HomeCard id="feedback" moreTo="/feedback" plain>
      <FittedList
        items={rows}
        empty={<div className={classes.empty}>{t("feedback.inbox_empty")}</div>}
        renderItem={item =>
          item.kind === "chat" ? (
            <Link
              key={item.row.id}
              className={classes.row}
              to={`/feedback?thread=${item.row.id}`}
            >
              <span className={classes.grow}>
                {item.row.username}
                <span className={classes.sub}>{item.row.last_preview}</span>
              </span>
              {item.row.unread_for_staff > 0 ? (
                <span className={classes.badge}>{item.row.unread_for_staff}</span>
              ) : null}
            </Link>
          ) : (
            <Link
              key={item.row.id}
              className={classes.row}
              to={`/feedback?wish=${item.row.id}`}
            >
              <span className={classes.grow}>
                {item.row.subject}
                <span className={classes.sub}>{item.row.author_name}</span>
              </span>
            </Link>
          )
        }
      />
    </HomeCard>
  )
}
