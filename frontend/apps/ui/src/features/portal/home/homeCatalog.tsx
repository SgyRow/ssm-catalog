import {
  FEEDBACK_MANAGE,
  NODE_VIEW,
  PORTAL_FEED_VIEW,
  PORTAL_VIEW,
  ROLE_VIEW,
  TAG_SELECT,
  TAG_VIEW,
  USER_ME,
  USER_VIEW,
  canManageTags
} from "@/scopes"
import {
  IconApps,
  IconBell,
  IconBook2,
  IconBookmark,
  IconClipboardList,
  IconDatabaseExport,
  IconEye,
  IconFolder,
  IconHelp,
  IconHistory,
  IconMasksTheater,
  IconMessageQuestion,
  IconMessages,
  IconNews,
  IconNotebook,
  IconPresentation,
  IconSearch,
  IconTag,
  IconUser,
  IconUsers,
  IconUsersGroup
} from "@tabler/icons-react"
import type {ComponentType} from "react"

import {
  BLOCK_IDS,
  JUMP_IDS,
  type BlockId,
  type JumpId
} from "@/features/portal/home/homeLayout"

export const QA_FOLDER_TITLE = "Спрашивали - Отвечаем"

export type MarkIcon = ComponentType<{
  size?: number
  stroke?: number
  className?: string
}>

export type HomeAccess = {
  scopes: string[]
  isSuperuser: boolean
  hasPortal: boolean
  hasMsp: boolean
  hasStands: boolean
  hasQa: boolean
}

type PageCopy = {
  titleKey: string
  textKey: string
  icon: MarkIcon
}

export const JUMP_CATALOG: Record<JumpId, PageCopy> = {
  msp: {titleKey: "home.jump_msp", textKey: "home.page.msp", icon: IconFolder},
  catalog: {titleKey: "portal.catalog_nav", textKey: "home.page.catalog", icon: IconBook2},
  stands: {titleKey: "portal.stands_nav", textKey: "home.page.stands", icon: IconPresentation},
  qa: {titleKey: "portal.qa_nav", textKey: "home.page.qa", icon: IconMessageQuestion},
  feed: {titleKey: "portal.feed_nav", textKey: "home.page.feed", icon: IconNews},
  categories: {
    titleKey: "home.jump_categories",
    textKey: "home.page.categories",
    icon: IconUsersGroup
  },
  handbook: {titleKey: "handbook.nav", textKey: "home.page.handbook", icon: IconNotebook},
  services: {titleKey: "services.nav", textKey: "home.page.services", icon: IconApps},
  search: {titleKey: "home.jump_search", textKey: "home.page.search", icon: IconSearch},
  favorites: {titleKey: "library.nav", textKey: "home.page.favorites", icon: IconBookmark},
  recent: {titleKey: "library.tab_recent", textKey: "home.page.recent", icon: IconHistory},
  watched: {titleKey: "library.tab_watched", textKey: "home.page.watched", icon: IconEye},
  tags: {titleKey: "tags.name", textKey: "home.page.tags", icon: IconTag},
  users: {titleKey: "users.name", textKey: "home.page.users", icon: IconUsers},
  roles: {titleKey: "roles.name", textKey: "home.page.roles", icon: IconMasksTheater},
  feedback: {titleKey: "feedback.inbox_nav", textKey: "home.page.feedback", icon: IconMessages},
  audit: {titleKey: "audit_log.nav", textKey: "home.page.audit", icon: IconClipboardList},
  backup: {titleKey: "backup.nav", textKey: "home.page.backup", icon: IconDatabaseExport},
  profile: {titleKey: "profile.title", textKey: "home.page.profile", icon: IconUser},
  help: {titleKey: "user_guide.title", textKey: "home.page.help", icon: IconHelp}
}

export const BLOCK_CATALOG: Record<BlockId, PageCopy> = {
  news: {titleKey: "portal.feed_title", textKey: "home.block.news", icon: IconNews},
  alerts: {titleKey: "home.alerts", textKey: "home.block.alerts", icon: IconBell},
  handbook: {titleKey: "handbook.title", textKey: "home.block.handbook", icon: IconNotebook},
  categories: {
    titleKey: "citizen_categories.nav",
    textKey: "home.block.categories",
    icon: IconUsersGroup
  },
  favorites: {titleKey: "home.favorites", textKey: "home.block.favorites", icon: IconBookmark},
  services: {titleKey: "services.nav", textKey: "home.block.services", icon: IconApps},
  search: {titleKey: "home.jump_search", textKey: "home.block.search", icon: IconSearch},
  stands: {titleKey: "portal.stands_nav", textKey: "home.block.stands", icon: IconPresentation},
  qa: {titleKey: "portal.qa_nav", textKey: "home.block.qa", icon: IconMessageQuestion},
  catalog: {titleKey: "portal.catalog_nav", textKey: "home.block.catalog", icon: IconBook2},
  recent: {titleKey: "library.tab_recent", textKey: "home.block.recent", icon: IconHistory},
  watched: {titleKey: "library.tab_watched", textKey: "home.block.watched", icon: IconEye},
  tags: {titleKey: "tags.name", textKey: "home.block.tags", icon: IconTag},
  feedback: {titleKey: "feedback.inbox_nav", textKey: "home.block.feedback", icon: IconMessages}
}

export function isMspFolderTitle(title: string): boolean {
  const n = title.toLowerCase().replaceAll("ё", "е")
  // "мер" is a prefix of "меры/мера", not a piece of "номер".
  const measureWord =
    /(^|[^a-zа-я0-9])мер(а|ы|е|у|ой|ами|ах)?(?![a-zа-я0-9])/i.test(n)
  const mspWord = /(^|[^a-zа-я0-9])мсп(?![a-zа-я0-9])/i.test(n)
  return measureWord || mspWord || n.includes("поддержк")
}

function hasScope(access: HomeAccess, scope: string): boolean {
  return access.isSuperuser || access.scopes.includes(scope)
}

function canOpenTags(access: HomeAccess): boolean {
  return (
    access.isSuperuser ||
    access.scopes.includes(TAG_VIEW) ||
    access.scopes.includes(TAG_SELECT) ||
    canManageTags(access.scopes)
  )
}

function canOpenFeedback(access: HomeAccess): boolean {
  return access.isSuperuser || access.scopes.includes(FEEDBACK_MANAGE)
}

export function canUseJump(id: JumpId, access: HomeAccess): boolean {
  switch (id) {
    case "msp":
      return access.hasPortal && access.hasMsp && hasScope(access, PORTAL_VIEW)
    case "catalog":
      return access.hasPortal && hasScope(access, PORTAL_VIEW)
    case "stands":
      return access.hasPortal && access.hasStands && hasScope(access, PORTAL_VIEW)
    case "qa":
      return access.hasPortal && access.hasQa && hasScope(access, PORTAL_VIEW)
    case "feed":
      return hasScope(access, PORTAL_FEED_VIEW)
    case "favorites":
    case "recent":
    case "watched":
      return hasScope(access, NODE_VIEW)
    case "tags":
      return canOpenTags(access)
    case "users":
      return hasScope(access, USER_VIEW)
    case "roles":
      return hasScope(access, ROLE_VIEW)
    case "feedback":
      return canOpenFeedback(access)
    case "audit":
    case "backup":
      return access.isSuperuser
    default:
      return true
  }
}

export function canUseBlock(id: BlockId, access: HomeAccess): boolean {
  switch (id) {
    case "news":
      return hasScope(access, PORTAL_FEED_VIEW)
    case "alerts":
      return hasScope(access, USER_ME)
    case "favorites":
    case "recent":
    case "watched":
      return hasScope(access, NODE_VIEW)
    case "stands":
      return access.hasPortal && access.hasStands && hasScope(access, PORTAL_VIEW)
    case "qa":
      return access.hasPortal && access.hasQa && hasScope(access, PORTAL_VIEW)
    case "catalog":
      return access.hasPortal && hasScope(access, PORTAL_VIEW)
    case "tags":
      return canOpenTags(access)
    case "feedback":
      return canOpenFeedback(access)
    default:
      return true
  }
}

export function orderedJumps(): JumpId[] {
  return [...JUMP_IDS]
}

export function orderedBlocks(): BlockId[] {
  return [...BLOCK_IDS]
}
