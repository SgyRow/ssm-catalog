import type {PortalNewsAttachment} from "@/features/portal/portalApiSlice"
import {drop_extension} from "@/utils"

export function newsAttachmentLabel(
  att: Pick<PortalNewsAttachment, "title" | "ctype">
): string {
  if (att.ctype === "document" || att.ctype === "file") {
    return drop_extension(att.title)
  }
  return att.title
}

export function newsAttachmentPath(
  att: Pick<PortalNewsAttachment, "node_id" | "handbook_article_id">
): string | null {
  if (att.handbook_article_id) {
    return `/handbook/${att.handbook_article_id}`
  }
  if (att.node_id) {
    return `/document/${att.node_id}`
  }
  return null
}
