import type {JumpId} from "@/features/portal/home/homeLayout"
import type {HomeTargets} from "@/features/portal/home/homeTargets"

export function jumpHref(id: JumpId, targets: HomeTargets): string | null {
  switch (id) {
    case "msp":
      return targets.mspPath
    case "catalog":
      return targets.catalogPath
    case "stands":
      return targets.standsPath
    case "qa":
      return targets.qaPath
    case "feed":
      return "/portal/feed"
    case "categories":
      return "/citizen-categories"
    case "handbook":
      return "/handbook"
    case "services":
      return "/services"
    case "search":
      return "/search?advanced=1"
    case "favorites":
      return "/library/favorites"
    case "recent":
      return "/library/recent"
    case "watched":
      return "/library/watched"
    case "tags":
      return "/tags"
    case "users":
      return "/users"
    case "roles":
      return "/roles"
    case "feedback":
      return "/feedback"
    case "audit":
      return "/audit-log"
    case "backup":
      return "/admin/backup"
    case "profile":
      return "/profile"
    case "help":
      return "/help"
    default:
      return null
  }
}
