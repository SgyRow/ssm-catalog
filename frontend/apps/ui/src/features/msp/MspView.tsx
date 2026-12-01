import {isEmptyMspBody} from "@/features/msp/html"
import {MspRichTextEditor, MspRichTextView} from "@/features/msp/MspRichText"
import MspNormativeSection from "@/features/msp/MspNormativeSection"
import {
  downloadMspPdf,
  useGetMspTypeQuery,
  useUpdateMspMutation,
  type Msp,
  type MspType
} from "@/features/msp/mspApiSlice"
import LibraryBookmarkButtons from "@/features/library/components/LibraryBookmarkButtons"
import {
  mspSectionHashId,
  parseMspSectionHash
} from "@/features/library/libraryItem"
import {useGetPortalNodesQuery} from "@/features/portal/portalApiSlice"
import {
  HideEmptyFolders,
  INFORMATION_FOLDER
} from "@/features/msp/occupiedFolders"
import {formatNodeDisplayTitle} from "@/utils"
import type {NodeType} from "@/types"
import {
  Accordion,
  Anchor,
  Button,
  Group,
  Loader,
  Paper,
  Skeleton,
  Stack,
  Switch,
  Text,
  TextInput,
  ThemeIcon
} from "@mantine/core"
import {notifications} from "@mantine/notifications"
import {
  IconChevronRight,
  IconDownload,
  IconFile,
  IconFolder,
  IconPencil
} from "@tabler/icons-react"
import {useCallback, useEffect, useMemo, useRef, useState} from "react"
import {Link, useLocation} from "react-router-dom"
import {useTranslation} from "react-i18next"

import classes from "./MspView.module.css"

/** Standard folder titles created by the backend inside a measure folder. */
const NORMATIVE_FOLDERS = new Set([
  "Нормативные правовые документы",
  "Нормативно-правовые документы"
])
/**
 * Document-like rendering of a measure: each filled section is shown as a
 * titled block of paragraphs. Users with update permission can edit the
 * title and section bodies in place.
 */
type ChildNav = {
  to: string
  state?: unknown
}

type EditField = {
  key: string
  type_section_id: string | null
  title: string
  body: string
  hidden: boolean
}

function NodeRow({
  row,
  childNav
}: {
  row: NodeType
  childNav?: (node: NodeType) => ChildNav
}) {
  const {t} = useTranslation()
  const isFolder = row.ctype === "folder"
  const nav = childNav?.(row)
  const titleBlock = (
    <Group wrap="nowrap" gap="md" align="flex-start" style={{flex: 1, minWidth: 0}}>
      <ThemeIcon
        variant="light"
        color={isFolder ? "yellow" : "gray"}
        size="lg"
        radius="md"
        aria-hidden
        style={{flexShrink: 0}}
      >
        {isFolder ? (
          <IconFolder size={20} stroke={1.5} />
        ) : (
          <IconFile size={20} stroke={1.5} />
        )}
      </ThemeIcon>
      <div className={classes.nodeTitleWrap}>
        <Text fw={600} size="md" className={classes.nodeTitle}>
          {formatNodeDisplayTitle(row.title, row.ctype)}
        </Text>
        <Text size="xs" c="dimmed">
          {isFolder
            ? t("msp.view.item_folder")
            : t("msp.view.item_document")}
        </Text>
      </div>
    </Group>
  )
  return (
    <Paper withBorder p="md" radius="md">
      <Group wrap="nowrap" gap="md" justify="space-between" align="flex-start">
        {nav ? (
          <Anchor
            component={Link}
            to={nav.to}
            state={nav.state}
            underline="never"
            c="var(--mantine-color-text)"
            style={{flex: 1, minWidth: 0}}
          >
            {titleBlock}
          </Anchor>
        ) : (
          titleBlock
        )}
        <Group gap="xs" wrap="nowrap" style={{flexShrink: 0}}>
          <LibraryBookmarkButtons nodeId={row.id} size="sm" />
          {nav ? (
            <IconChevronRight
              size={18}
              stroke={1.5}
              color="var(--mantine-color-dimmed)"
              style={{marginTop: 4}}
              aria-hidden
            />
          ) : null}
        </Group>
      </Group>
    </Paper>
  )
}

const REVEAL_PADDING = 12

/**
 * How far to scroll so an expanded block is fully visible.
 * A block taller than the pane is aligned to the top of the pane: the
 * start of the list is what readers miss when it opens below the fold.
 */
function scrollDeltaToReveal(
  itemTop: number,
  itemBottom: number,
  viewTop: number,
  viewBottom: number
): number {
  const visibleTop = viewTop + REVEAL_PADDING
  const visibleBottom = viewBottom - REVEAL_PADDING
  const hiddenBelow = itemBottom - visibleBottom
  if (hiddenBelow <= 1) {
    return 0
  }
  const viewHeight = visibleBottom - visibleTop
  const itemHeight = itemBottom - itemTop
  if (itemHeight <= viewHeight) {
    return hiddenBelow
  }
  const alignTop = itemTop - visibleTop
  return alignTop > 1 ? alignTop : 0
}

function scrollParentOf(node: HTMLElement): HTMLElement | null {
  let el = node.parentElement
  while (el) {
    const overflowY = window.getComputedStyle(el).overflowY
    if (
      overflowY === "auto" ||
      overflowY === "scroll" ||
      overflowY === "overlay"
    ) {
      return el
    }
    el = el.parentElement
  }
  return null
}

function revealIfClipped(node: HTMLElement | null) {
  if (!node) {
    return
  }
  const item = node.getBoundingClientRect()
  const scroller = scrollParentOf(node)
  const view = scroller
    ? scroller.getBoundingClientRect()
    : {top: 0, bottom: window.innerHeight}
  const delta = scrollDeltaToReveal(
    item.top,
    item.bottom,
    view.top,
    view.bottom
  )
  if (delta <= 1) {
    return
  }
  const target = scroller ?? window
  target.scrollBy({top: delta, behavior: "smooth"})
}

/**
 * After a folder opens, scroll once its height settles.
 * `contentReady` stays false while rows are still loading so a late
 * list still pulls the pane down. The observer then stops, and a nested
 * folder can reveal itself without scrolling this one back to the top.
 */
function useRevealClipped(active: boolean, contentReady: boolean) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!active) {
      return
    }
    const el = ref.current
    if (!el) {
      return
    }
    let timer = 0
    let observer: ResizeObserver
    const started = performance.now()
    const schedule = () => {
      window.clearTimeout(timer)
      // The accordion animates its height for ~200ms. ResizeObserver may
      // not tick every frame, so don't measure until that animation can finish.
      const wait = Math.max(80, 260 - (performance.now() - started))
      timer = window.setTimeout(() => {
        revealIfClipped(el)
        if (contentReady) {
          observer.disconnect()
        }
      }, wait)
    }
    observer = new ResizeObserver(schedule)
    observer.observe(el)
    schedule()
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [active, contentReady])

  return ref
}

/**
 * Category folder under informational materials: expands in place (like
 * normative folders) and lists documents inside instead of navigating away.
 */
function InfoCategoryFolder({
  folder,
  childNav,
  open
}: {
  folder: NodeType
  childNav?: (node: NodeType) => ChildNav
  open: boolean
}) {
  const {t} = useTranslation()
  const {data, isLoading} = useGetPortalNodesQuery({
    parentId: folder.id,
    page_size: 100
  })
  const itemRef = useRevealClipped(open, !isLoading)
  const documents = (data?.items ?? []).filter(
    item => item.ctype === "document"
  )

  return (
    <Accordion.Item value={folder.id} ref={itemRef}>
      <div className={classes.sectionHead}>
        <Accordion.Control>
          <Group gap="sm" wrap="nowrap">
            <ThemeIcon
              variant="light"
              color="yellow"
              size="sm"
              radius="md"
              aria-hidden
            >
              <IconFolder size={14} stroke={1.5} />
            </ThemeIcon>
            <Text size="sm" fw={600}>
              {folder.title}
            </Text>
          </Group>
        </Accordion.Control>
        <div className={classes.sectionActions}>
          <LibraryBookmarkButtons nodeId={folder.id} size="sm" />
        </div>
      </div>
      <Accordion.Panel>
        {isLoading ? (
          <Loader size="sm" my="xs" />
        ) : documents.length === 0 ? (
          <Text size="xs" c="dimmed">
            {t("msp.view.folder_empty")}
          </Text>
        ) : (
          <Stack gap="xs">
            {documents.map(row => (
              <NodeRow key={row.id} row={row} childNav={childNav} />
            ))}
          </Stack>
        )}
      </Accordion.Panel>
    </Accordion.Item>
  )
}

/**
 * Informational materials: the section shell is shown immediately; empty
 * category folders are dropped once occupancy probes finish. Category
 * folders expand inline (same pattern as normative folders).
 */
function MspFolderSection({
  node,
  childNav
}: {
  node: NodeType
  childNav?: (node: NodeType) => ChildNav
}) {
  const [opened, setOpened] = useState<string | null>(null)
  const [openedCategories, setOpenedCategories] = useState<string[]>([])
  const {data, isLoading, isError} = useGetPortalNodesQuery({
    parentId: node.id,
    page_size: 100
  })
  const sectionRef = useRevealClipped(opened === node.id, !isLoading)
  const items = data?.items ?? []

  return (
    <HideEmptyFolders items={items} enabled={!isError}>
      {({pending, visible}) => {
        // Show the section shell as soon as the measure folder is known;
        // occupancy probes may still be running for category folders.
        if (!isLoading && !pending && visible.length === 0) {
          return null
        }
        const categoryFolders = visible.filter(row => row.ctype === "folder")
        const directDocuments = visible.filter(row => row.ctype === "document")

        return (
          <Accordion
            chevronPosition="left"
            variant="separated"
            value={opened}
            onChange={setOpened}
          >
            <Accordion.Item value={node.id} ref={sectionRef}>
              <div className={classes.sectionHead}>
                <Accordion.Control>
                  <Group gap="sm" wrap="nowrap">
                    <ThemeIcon
                      variant="light"
                      color="yellow"
                      size="md"
                      radius="md"
                      aria-hidden
                    >
                      <IconFolder size={18} stroke={1.5} />
                    </ThemeIcon>
                    <Text size="sm" fw={600}>
                      {node.title}
                    </Text>
                  </Group>
                </Accordion.Control>
                <div className={classes.sectionActions}>
                  <LibraryBookmarkButtons nodeId={node.id} size="sm" />
                </div>
              </div>
              <Accordion.Panel>
                {isLoading ? (
                  <Loader size="sm" my="xs" />
                ) : (
                  <Stack gap="xs">
                    {categoryFolders.length > 0 ? (
                      <Accordion
                        multiple
                        chevronPosition="left"
                        variant="separated"
                        value={openedCategories}
                        onChange={setOpenedCategories}
                      >
                        {categoryFolders.map(folder => (
                          <InfoCategoryFolder
                            key={folder.id}
                            folder={folder}
                            open={openedCategories.includes(folder.id)}
                            childNav={childNav}
                          />
                        ))}
                      </Accordion>
                    ) : null}
                    {directDocuments.map(row => (
                      <NodeRow key={row.id} row={row} childNav={childNav} />
                    ))}
                  </Stack>
                )}
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        )
      }}
    </HideEmptyFolders>
  )
}

function buildEditFields(msp: Msp, mspType: MspType | undefined): EditField[] {
  const byTypeId = new Map(
    msp.sections
      .filter(s => s.type_section_id)
      .map(s => [s.type_section_id as string, s])
  )
  const fields: EditField[] = []
  const seen = new Set<string>()

  for (const ts of mspType?.sections ?? []) {
    const existing = byTypeId.get(ts.id)
    fields.push({
      key: ts.id,
      type_section_id: ts.id,
      // The per-measure title wins (a measure may be renamed locally);
      // fall back to the type section title.
      title: existing?.title ?? ts.title,
      body: existing?.body ?? "",
      hidden: existing?.hidden ?? false
    })
    seen.add(ts.id)
  }

  for (const section of msp.sections) {
    const tid = section.type_section_id
    if (tid && seen.has(tid)) {
      continue
    }
    const key = tid ?? `orphan-${section.id}`
    fields.push({
      key,
      type_section_id: tid,
      title: section.title,
      body: section.body ?? "",
      hidden: section.hidden
    })
    if (tid) {
      seen.add(tid)
    }
  }

  if (fields.length === 0) {
    for (const section of msp.sections) {
      fields.push({
        key: section.id,
        type_section_id: section.type_section_id,
        title: section.title,
        body: section.body ?? "",
        hidden: section.hidden
      })
    }
  }

  return fields
}

export default function MspView({
  msp,
  childrenNodes = [],
  childNav,
  canEdit = false
}: {
  msp: Msp
  childrenNodes?: NodeType[]
  childNav?: (node: NodeType) => ChildNav
  canEdit?: boolean
}) {
  const {t} = useTranslation()
  const location = useLocation()
  const hashSectionId = parseMspSectionHash(location.hash)
  const [openedSections, setOpenedSections] = useState<string[]>(() =>
    hashSectionId ? [hashSectionId] : []
  )
  const [downloading, setDownloading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(msp.title)
  const [bodies, setBodies] = useState<Record<string, string>>({})
  // Per-measure draft state: renamed section titles and section visibility.
  // These apply to this measure only (the type/template is not changed).
  const [titles, setTitles] = useState<Record<string, string>>({})
  const [hiddenMap, setHiddenMap] = useState<Record<string, boolean>>({})

  // The standard folders get their own slots in the layout: the normative
  // one is shown above all sections, the information one below them.
  const normativeFolder = childrenNodes.find(
    n => n.ctype === "folder" && NORMATIVE_FOLDERS.has(n.title)
  )
  const infoFolder = childrenNodes.find(
    n => n.ctype === "folder" && n.title === INFORMATION_FOLDER
  )
  const otherNodes = childrenNodes.filter(
    n => n !== normativeFolder && n !== infoFolder
  )

  const {data: mspType} = useGetMspTypeQuery(msp.msp_type_id, {
    skip: !canEdit && !editing
  })
  const [updateMsp, {isLoading: saving}] = useUpdateMspMutation()

  const editFields = useMemo(
    () => buildEditFields(msp, mspType),
    [msp, mspType]
  )

  // Sections hidden for this measure are not rendered in the read view.
  const visibleSections = useMemo(
    () => (msp.sections ?? []).filter(s => !s.hidden),
    [msp.sections]
  )

  useEffect(() => {
    if (!editing) {
      return
    }
    setBodies(prev => {
      const next = {...prev}
      let changed = false
      for (const field of editFields) {
        if (!(field.key in next)) {
          next[field.key] = field.body
          changed = true
        }
      }
      return changed ? next : prev
    })
    setTitles(prev => {
      const next = {...prev}
      let changed = false
      for (const field of editFields) {
        if (!(field.key in next)) {
          next[field.key] = field.title
          changed = true
        }
      }
      return changed ? next : prev
    })
    setHiddenMap(prev => {
      const next = {...prev}
      let changed = false
      for (const field of editFields) {
        if (!(field.key in next)) {
          next[field.key] = field.hidden
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [editing, editFields])

  const startEdit = () => {
    setTitle(msp.title)
    const nextBodies: Record<string, string> = {}
    const nextTitles: Record<string, string> = {}
    const nextHidden: Record<string, boolean> = {}
    for (const field of buildEditFields(msp, mspType)) {
      nextBodies[field.key] = field.body
      nextTitles[field.key] = field.title
      nextHidden[field.key] = field.hidden
    }
    setBodies(nextBodies)
    setTitles(nextTitles)
    setHiddenMap(nextHidden)
    setEditing(true)
  }

  const cancelEdit = () => {
    setEditing(false)
    setTitle(msp.title)
    setBodies({})
    setTitles({})
    setHiddenMap({})
  }

  const onSave = async () => {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      return
    }
    try {
      await updateMsp({
        msp_id: msp.id,
        title: trimmedTitle,
        sections: editFields.map(field => ({
          type_section_id: field.type_section_id,
          title: (titles[field.key] ?? field.title).trim(),
          body: bodies[field.key] ?? "",
          hidden: hiddenMap[field.key] ?? field.hidden
        }))
      }).unwrap()
      setEditing(false)
      notifications.show({message: t("msp.view.saved"), color: "green"})
    } catch (error) {
      notifications.show({
        title: t("msp.view.save_error"),
        message: error instanceof Error ? error.message : "",
        color: "red"
      })
    }
  }

  useEffect(() => {
    if (!hashSectionId) {
      return
    }
    setOpenedSections(prev =>
      prev.includes(hashSectionId) ? prev : [...prev, hashSectionId]
    )
    const el = document.getElementById(mspSectionHashId(hashSectionId))
    el?.scrollIntoView({block: "start", behavior: "smooth"})
  }, [hashSectionId])

  const onDownload = useCallback(async () => {
    setDownloading(true)
    try {
      await downloadMspPdf(msp.id, msp.title)
    } catch (error) {
      notifications.show({
        title: t("msp.view.pdf_error"),
        message:
          error instanceof Error && error.message
            ? error.message
            : "",
        color: "red"
      })
    } finally {
      setDownloading(false)
    }
  }, [msp.id, msp.title, t])

  return (
    <Stack gap="md" className={classes.root}>
      <Group
        justify="space-between"
        align="flex-start"
        wrap="wrap"
        gap="sm"
        className={classes.header}
      >
        <div style={{minWidth: 0, flex: 1}}>
          {editing ? (
            <TextInput
              value={title}
              onChange={e => setTitle(e.currentTarget.value)}
              label={t("msp.form.title")}
            />
          ) : (
            <>
              <Text size="lg" fw={700}>
                {msp.title}
              </Text>
              {msp.msp_type_name ? (
                <Text size="sm" c="dimmed">
                  {msp.msp_type_name}
                </Text>
              ) : null}
            </>
          )}
        </div>
        <Group gap="xs" wrap="nowrap">
          <LibraryBookmarkButtons nodeId={msp.node_id} size="lg" />
          {canEdit && !editing ? (
            <Button
              variant="default"
              leftSection={<IconPencil size={16} />}
              onClick={startEdit}
            >
              {t("msp.view.edit")}
            </Button>
          ) : null}
          <Button
            variant="light"
            leftSection={<IconDownload size={16} />}
            onClick={onDownload}
            loading={downloading}
            disabled={editing}
          >
            {t("msp.view.download_pdf")}
          </Button>
        </Group>
      </Group>

      {editing ? (
        <>
          <Stack gap="sm" className={classes.scroll}>
            <MspNormativeSection
              mspId={msp.id}
              folderNode={normativeFolder}
              childNav={childNav}
              canEdit
            />
            <Text size="xs" c="dimmed">
              {t("msp.form.rename_hint")}
            </Text>
            <Accordion
              multiple
              defaultValue={[]}
              chevronPosition="left"
              variant="separated"
            >
              {editFields.map(field => (
                <Accordion.Item key={field.key} value={field.key}>
                  <Accordion.Control>
                    <Group justify="space-between" wrap="nowrap" gap="sm">
                      <Text size="sm" fw={600}>
                        {(titles[field.key] ?? field.title).trim() || field.title}
                      </Text>
                      {isEmptyMspBody(bodies[field.key] ?? "") ? (
                        <Text size="xs" c="dimmed">
                          {t("msp.form.empty_section")}
                        </Text>
                      ) : hiddenMap[field.key] ? (
                        <Text size="xs" c="dimmed">
                          {t("msp.form.hidden_section")}
                        </Text>
                      ) : (
                        <Text size="xs" c="dimmed">
                          {t("msp.form.filled_section")}
                        </Text>
                      )}
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <TextInput
                      label={t("msp.form.section_title")}
                      placeholder={field.title}
                      value={titles[field.key] ?? field.title}
                      onChange={e => {
                        const value = e.target.value
                        setTitles(prev => ({
                          ...prev,
                          [field.key]: value
                        }))
                      }}
                      mb="xs"
                    />
                    <Group mb="xs">
                      <Switch
                        size="sm"
                        label={t("msp.form.visible")}
                        labelPosition="right"
                        checked={hiddenMap[field.key] ?? field.hidden}
                        onChange={e => {
                          const next = e.target.checked
                          setHiddenMap(prev => ({
                            ...prev,
                            [field.key]: next
                          }))
                        }}
                      />
                    </Group>
                    <MspRichTextEditor
                      value={bodies[field.key] ?? ""}
                      placeholder={t("msp.form.body_placeholder")}
                      onChange={html =>
                        setBodies(prev => ({
                          ...prev,
                          [field.key]: html
                        }))
                      }
                    />
                  </Accordion.Panel>
                </Accordion.Item>
              ))}
            </Accordion>
          </Stack>
          <Group justify="flex-end" className={classes.footer}>
            <Button variant="default" onClick={cancelEdit} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => void onSave()}
              loading={saving}
              disabled={!title.trim()}
            >
              {t("common.save")}
            </Button>
          </Group>
        </>
      ) : visibleSections.length === 0 && childrenNodes.length === 0 ? (
        <Text size="sm" c="dimmed">
          {t("msp.view.empty")}
        </Text>
      ) : (
        <Stack gap="sm" className={classes.scroll}>
          <MspNormativeSection
            mspId={msp.id}
            folderNode={normativeFolder}
            childNav={childNav}
            canEdit={false}
          />
          {visibleSections.length > 0 ? (
            <Accordion
              multiple
              value={openedSections}
              onChange={setOpenedSections}
              chevronPosition="left"
              variant="separated"
            >
              {visibleSections.map(section => {
                const sectionKey = section.type_section_id ?? section.id
                return (
                  <Accordion.Item
                    key={section.id}
                    value={sectionKey}
                    id={
                      section.type_section_id
                        ? mspSectionHashId(section.type_section_id)
                        : undefined
                    }
                  >
                    <div className={classes.sectionHead}>
                      <Accordion.Control>
                        <Text size="sm" fw={600}>
                          {section.title}
                        </Text>
                      </Accordion.Control>
                      {section.type_section_id ? (
                        <div className={classes.sectionActions}>
                          <LibraryBookmarkButtons
                            mspId={msp.id}
                            typeSectionId={section.type_section_id}
                            size="sm"
                          />
                        </div>
                      ) : null}
                    </div>
                    <Accordion.Panel>
                      <MspRichTextView html={section.body ?? ""} />
                    </Accordion.Panel>
                  </Accordion.Item>
                )
              })}
            </Accordion>
          ) : null}
          {infoFolder ? (
            <MspFolderSection node={infoFolder} childNav={childNav} />
          ) : null}
          {otherNodes.length > 0 ? (
            <>
              <Text size="sm" fw={600} mt={visibleSections.length > 0 ? "xs" : 0}>
                {t("msp.view.folder_items")}
              </Text>
              {otherNodes.map(row => (
                <NodeRow key={row.id} row={row} childNav={childNav} />
              ))}
            </>
          ) : null}
        </Stack>
      )}
    </Stack>
  )
}

export function MspViewSkeleton() {
  return (
    <Stack gap="sm" mt="md">
      <Skeleton height={28} width="60%" />
      <Skeleton height={80} />
      <Skeleton height={80} />
    </Stack>
  )
}
