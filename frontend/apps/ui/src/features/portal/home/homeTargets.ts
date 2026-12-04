import {STANDS_SECTION} from "@/features/msp/standSection"
import {QA_FOLDER_TITLE, isMspFolderTitle} from "@/features/portal/home/homeCatalog"
import {
  useGetPortalNodesQuery,
  useGetPortalRootQuery
} from "@/features/portal/portalApiSlice"
import {makePortalDocumentNavState} from "@/features/portal/portalNavState"
import type {NodeType} from "@/types"

export type HomeTargets = {
  catalogId: string | null
  catalogPath: string | null
  mspPath: string | null
  standsId: string | null
  standsPath: string | null
  qaId: string | null
  qaPath: string | null
  documentNavState: ReturnType<typeof makePortalDocumentNavState> | null
}

export function useHomeTargets(canBrowse: boolean) {
  const {data: portalRoot, isLoading} = useGetPortalRootQuery(undefined, {
    skip: !canBrowse
  })
  const {data: rootNodes} = useGetPortalNodesQuery(
    {parentId: portalRoot?.id ?? "", page_size: 100},
    {skip: !canBrowse || !portalRoot?.id}
  )
  const folders = (rootNodes?.items ?? []).filter(row => row.ctype === "folder")
  const msp = folders.find(row => isMspFolderTitle(row.title))
  const stands = folders.find(row => row.title === STANDS_SECTION)
  const qa = folders.find(row => row.title === QA_FOLDER_TITLE)
  const catalogId = portalRoot?.id ?? null
  const catalogPath = catalogId ? `/portal/folder/${catalogId}` : null

  const targets: HomeTargets = {
    catalogId,
    catalogPath,
    // A dedicated measures folder when the viewer can see one.
    // Otherwise the library root, where those measures are filed.
    mspPath: msp ? `/portal/folder/${msp.id}` : catalogPath,
    standsId: stands?.id ?? null,
    standsPath: stands ? `/portal/folder/${stands.id}` : null,
    qaId: qa?.id ?? null,
    qaPath: qa ? `/portal/folder/${qa.id}` : null,
    documentNavState: portalRoot ? makePortalDocumentNavState(portalRoot) : null
  }

  return {loading: canBrowse && isLoading, targets}
}

export function nodeHref(node: NodeType): string {
  if (node.ctype === "folder") {
    return `/portal/folder/${node.id}`
  }
  return `/document/${node.id}`
}
