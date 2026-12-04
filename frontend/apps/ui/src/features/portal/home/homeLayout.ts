export const JUMP_IDS = [
  "msp",
  "catalog",
  "stands",
  "qa",
  "feed",
  "categories",
  "handbook",
  "services",
  "search",
  "favorites",
  "recent",
  "watched",
  "tags",
  "users",
  "roles",
  "feedback",
  "audit",
  "backup",
  "profile",
  "help"
] as const

export const BLOCK_IDS = [
  "news",
  "alerts",
  "handbook",
  "categories",
  "favorites",
  "services",
  "search",
  "stands",
  "qa",
  "catalog",
  "recent",
  "watched",
  "tags",
  "feedback"
] as const

export type JumpId = (typeof JUMP_IDS)[number]
export type BlockId = (typeof BLOCK_IDS)[number]

export type HomeLayout = {
  jumps: JumpId[]
  blocks: BlockId[]
}

export const DEFAULT_JUMPS: JumpId[] = [
  "msp",
  "categories",
  "search",
  "services"
]

export const DEFAULT_BLOCKS: BlockId[] = [
  "news",
  "handbook",
  "categories",
  "alerts",
  "favorites"
]

const STORAGE_KEY = "ssm-catalog.home-layout.v1"

function isJumpId(value: unknown): value is JumpId {
  return typeof value === "string" && (JUMP_IDS as readonly string[]).includes(value)
}

function isBlockId(value: unknown): value is BlockId {
  return typeof value === "string" && (BLOCK_IDS as readonly string[]).includes(value)
}

function unique<T extends string>(values: unknown, accept: (value: unknown) => value is T): T[] {
  if (!Array.isArray(values)) {
    return []
  }
  const seen = new Set<T>()
  const result: T[] = []
  for (const value of values) {
    if (!accept(value) || seen.has(value)) {
      continue
    }
    seen.add(value)
    result.push(value)
  }
  return result
}

export function defaultHomeLayout(): HomeLayout {
  return {jumps: [...DEFAULT_JUMPS], blocks: [...DEFAULT_BLOCKS]}
}

export function loadHomeLayout(userId: string | undefined): HomeLayout {
  if (!userId || typeof localStorage === "undefined") {
    return defaultHomeLayout()
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}.${userId}`)
    if (!raw) {
      return defaultHomeLayout()
    }
    const parsed = JSON.parse(raw) as {jumps?: unknown; blocks?: unknown}
    return {
      jumps: unique(parsed.jumps, isJumpId),
      blocks: unique(parsed.blocks, isBlockId)
    }
  } catch {
    return defaultHomeLayout()
  }
}

export function saveHomeLayout(userId: string, layout: HomeLayout) {
  localStorage.setItem(`${STORAGE_KEY}.${userId}`, JSON.stringify(layout))
}

export function moveVisible<T extends string>(list: T[], id: T, dir: -1 | 1, visible: T[]): T[] {
  const vIndex = visible.indexOf(id)
  const neighbor = visible[vIndex + dir]
  if (!neighbor) {
    return list
  }
  const copy = list.slice()
  const from = copy.indexOf(id)
  const to = copy.indexOf(neighbor)
  if (from < 0 || to < 0) {
    return list
  }
  copy[from] = neighbor
  copy[to] = id
  return copy
}
