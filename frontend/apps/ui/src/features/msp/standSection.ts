/** Portal folder that holds one subfolder per measure (stand materials). */
export const STANDS_SECTION = "Оформление стендов"

/** Portal folder that holds center documents (hidden from the library root). */
export const CENTER_DOCS_SECTION = "Документы центра"

/** Portal-root sections that are not part of the library catalog. */
export const HIDDEN_PORTAL_SECTIONS = [STANDS_SECTION, CENTER_DOCS_SECTION]

/** True when `title` names a portal-root section hidden from the catalog. */
export function isHiddenPortalSection(title: string): boolean {
  return HIDDEN_PORTAL_SECTIONS.includes(title)
}
