import {
  useGetHandbookArticlesQuery,
  useGetHandbookFoldersQuery,
  type HandbookArticle
} from "@/features/handbook/handbookApiSlice"
import PortalSubtreeDocumentSearch from "@/features/portal/components/PortalSubtreeDocumentSearch"
import {newsAttachmentLabel} from "@/features/portal/newsAttachment"
import {useGetPortalNodesQuery} from "@/features/portal/portalApiSlice"
import {drop_extension} from "@/utils"
import {
  Anchor,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  ScrollArea,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title
} from "@mantine/core"
import {IconFile, IconFolder, IconNotes} from "@tabler/icons-react"
import {useEffect, useMemo, useState} from "react"
import {useTranslation} from "react-i18next"

export type AttachmentPick = {
  source: "node" | "handbook"
  id: string
  title: string
  ctype: string
}

type FolderCrumb = {id: string; title: string}

type Props = {
  opened: boolean
  onClose: () => void
  portalRoot: {id: string; title: string} | null
  value: AttachmentPick[]
  onChange: (next: AttachmentPick[]) => void
  maxAttachments?: number
}

const HANDBOOK_ROOT = "__handbook_root__"
const HANDBOOK_LOOSE = "__handbook_loose__"

export default function NewsAttachmentPickerModal({
  opened,
  onClose,
  portalRoot,
  value,
  onChange,
  maxAttachments = 30
}: Props) {
  const {t} = useTranslation()
  const portalRootLabel = t("portal.root_folder")
  const handbookRootLabel = t("handbook.nav")
  const [source, setSource] = useState<"catalog" | "handbook">(
    portalRoot ? "catalog" : "handbook"
  )
  const [stack, setStack] = useState<FolderCrumb[]>([])
  const [handbookStack, setHandbookStack] = useState<FolderCrumb[]>([])
  const [handbookQuery, setHandbookQuery] = useState("")

  useEffect(() => {
    if (!opened) {
      return
    }
    setSource(portalRoot ? "catalog" : "handbook")
    setStack(
      portalRoot ? [{id: portalRoot.id, title: portalRootLabel}] : []
    )
    setHandbookStack([{id: HANDBOOK_ROOT, title: handbookRootLabel}])
    setHandbookQuery("")
  }, [opened, portalRoot, portalRootLabel, handbookRootLabel])

  const parentId = stack[stack.length - 1]?.id
  const {data, isLoading} = useGetPortalNodesQuery(
    {parentId: parentId ?? "", page_size: 200},
    {skip: !opened || source !== "catalog" || !parentId}
  )
  const {data: articles, isLoading: articlesLoading} = useGetHandbookArticlesQuery(
    undefined,
    {skip: !opened || source !== "handbook"}
  )
  const {data: folders, isLoading: foldersLoading} = useGetHandbookFoldersQuery(
    undefined,
    {skip: !opened || source !== "handbook"}
  )

  const items = useMemo(() => data?.items ?? [], [data?.items])
  const handbookFolderId = handbookStack[handbookStack.length - 1]?.id
  const handbookTerm = handbookQuery.trim().toLowerCase()
  const searchingHandbook = handbookTerm.length >= 2

  const handbookRows = useMemo(() => {
    const all = articles ?? []
    if (searchingHandbook) {
      return all.filter(item => item.title.toLowerCase().includes(handbookTerm))
    }
    if (handbookFolderId === HANDBOOK_LOOSE) {
      return all.filter(item => !item.folder_id)
    }
    if (handbookFolderId && handbookFolderId !== HANDBOOK_ROOT) {
      return all.filter(item => item.folder_id === handbookFolderId)
    }
    return []
  }, [articles, handbookFolderId, handbookTerm, searchingHandbook])

  const looseCount = useMemo(
    () => (articles ?? []).filter(item => !item.folder_id).length,
    [articles]
  )
  const sortedFolders = useMemo(
    () =>
      [...(folders ?? [])].sort(
        (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, "ru")
      ),
    [folders]
  )

  const isPicked = (sourceName: AttachmentPick["source"], id: string) =>
    value.some(item => item.source === sourceName && item.id === id)

  const addPick = (pick: AttachmentPick) => {
    if (isPicked(pick.source, pick.id) || value.length >= maxAttachments) {
      return
    }
    onChange([...value, pick])
  }

  const addDocument = (node: {id: string; title: string; ctype?: string}) => {
    if (node.ctype && node.ctype !== "document") {
      return
    }
    addPick({
      source: "node",
      id: node.id,
      title: node.title,
      ctype: "document"
    })
  }

  const addHandbook = (item: HandbookArticle) => {
    addPick({
      source: "handbook",
      id: item.id,
      title: item.title,
      ctype: item.kind
    })
  }

  const pickLabel = (pick: AttachmentPick) =>
    newsAttachmentLabel({title: pick.title, ctype: pick.ctype})

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("portal.news_pick_attachments")}
      size="lg"
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t("portal.news_pick_attachments_hint")}
        </Text>
        {portalRoot ? (
          <SegmentedControl
            value={source}
            onChange={next => setSource(next as "catalog" | "handbook")}
            data={[
              {value: "catalog", label: t("portal.news_source_catalog")},
              {value: "handbook", label: t("portal.news_source_handbook")}
            ]}
          />
        ) : null}
        {source === "catalog" && portalRoot ? (
          <>
            <PortalSubtreeDocumentSearch
              underId={portalRoot.id}
              active={opened}
              renderAction={item => (
                <Button
                  size="compact-xs"
                  variant="light"
                  disabled={
                    isPicked("node", item.id) || value.length >= maxAttachments
                  }
                  onClick={() => addDocument(item)}
                >
                  {isPicked("node", item.id)
                    ? t("portal.news_attachment_added")
                    : t("portal.news_add_document")}
                </Button>
              )}
            />
            <Group gap="xs" wrap="wrap">
              {stack.map((crumb, idx) => (
                <Group gap={4} key={crumb.id} wrap="nowrap">
                  {idx > 0 ? <Text size="sm">/</Text> : null}
                  <Anchor
                    component="button"
                    type="button"
                    size="sm"
                    onClick={() => setStack(stack.slice(0, idx + 1))}
                  >
                    {crumb.title}
                  </Anchor>
                </Group>
              ))}
            </Group>
            <Paper withBorder>
              {isLoading ? (
                <Loader p="md" />
              ) : (
                <ScrollArea h={280}>
                  <Table striped highlightOnHover>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t("portal.col_name")}</Table.Th>
                        <Table.Th>{t("portal.col_type")}</Table.Th>
                        <Table.Th />
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {items.map(row => (
                        <Table.Tr key={row.id}>
                          <Table.Td>
                            {row.ctype === "folder" ? (
                              <Group gap="xs">
                                <IconFolder size={18} />
                                <Anchor
                                  component="button"
                                  type="button"
                                  onClick={() =>
                                    setStack([
                                      ...stack,
                                      {id: row.id, title: row.title}
                                    ])
                                  }
                                >
                                  {row.title}
                                </Anchor>
                              </Group>
                            ) : (
                              <Group gap="xs">
                                <IconFile size={18} />
                                <Text size="sm">{drop_extension(row.title)}</Text>
                              </Group>
                            )}
                          </Table.Td>
                          <Table.Td>
                            {row.ctype === "folder"
                              ? t("portal.type_folder")
                              : t("portal.type_document")}
                          </Table.Td>
                          <Table.Td>
                            {row.ctype === "document" ? (
                              <Button
                                size="compact-xs"
                                variant="light"
                                disabled={
                                  isPicked("node", row.id) ||
                                  value.length >= maxAttachments
                                }
                                onClick={() => addDocument(row)}
                              >
                                {isPicked("node", row.id)
                                  ? t("portal.news_attachment_added")
                                  : t("portal.news_add_document")}
                              </Button>
                            ) : null}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </ScrollArea>
              )}
            </Paper>
          </>
        ) : (
          <>
            <TextInput
              value={handbookQuery}
              onChange={event => setHandbookQuery(event.currentTarget.value)}
              placeholder={t("portal.news_handbook_search")}
            />
            {searchingHandbook ? null : (
              <Group gap="xs" wrap="wrap">
                {handbookStack.map((crumb, idx) => (
                  <Group gap={4} key={crumb.id} wrap="nowrap">
                    {idx > 0 ? <Text size="sm">/</Text> : null}
                    <Anchor
                      component="button"
                      type="button"
                      size="sm"
                      onClick={() => setHandbookStack(handbookStack.slice(0, idx + 1))}
                    >
                      {crumb.title}
                    </Anchor>
                  </Group>
                ))}
              </Group>
            )}
            <Paper withBorder>
              {articlesLoading || foldersLoading ? (
                <Loader p="md" />
              ) : (
                <ScrollArea h={280}>
                  <Table striped highlightOnHover>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t("portal.col_name")}</Table.Th>
                        <Table.Th>{t("portal.col_type")}</Table.Th>
                        <Table.Th />
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {!searchingHandbook && handbookFolderId === HANDBOOK_ROOT
                        ? sortedFolders.map(folder => (
                            <Table.Tr key={folder.id}>
                              <Table.Td>
                                <Group gap="xs">
                                  <IconFolder size={18} />
                                  <Anchor
                                    component="button"
                                    type="button"
                                    onClick={() =>
                                      setHandbookStack([
                                        ...handbookStack,
                                        {id: folder.id, title: folder.title}
                                      ])
                                    }
                                  >
                                    {folder.title}
                                  </Anchor>
                                </Group>
                              </Table.Td>
                              <Table.Td>{t("portal.type_folder")}</Table.Td>
                              <Table.Td />
                            </Table.Tr>
                          ))
                        : null}
                      {!searchingHandbook &&
                      handbookFolderId === HANDBOOK_ROOT &&
                      looseCount > 0 ? (
                        <Table.Tr>
                          <Table.Td>
                            <Group gap="xs">
                              <IconFolder size={18} />
                              <Anchor
                                component="button"
                                type="button"
                                onClick={() =>
                                  setHandbookStack([
                                    ...handbookStack,
                                    {
                                      id: HANDBOOK_LOOSE,
                                      title: t("handbook.uncategorized")
                                    }
                                  ])
                                }
                              >
                                {t("handbook.uncategorized")}
                              </Anchor>
                            </Group>
                          </Table.Td>
                          <Table.Td>{t("portal.type_folder")}</Table.Td>
                          <Table.Td />
                        </Table.Tr>
                      ) : null}
                      {handbookRows.map(row => (
                        <Table.Tr key={row.id}>
                          <Table.Td>
                            <Group gap="xs">
                              {row.kind === "file" ? (
                                <IconFile size={18} />
                              ) : (
                                <IconNotes size={18} />
                              )}
                              <Text size="sm">
                                {newsAttachmentLabel({
                                  title: row.title,
                                  ctype: row.kind
                                })}
                              </Text>
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            {row.kind === "file"
                              ? t("portal.type_document")
                              : t("portal.type_article")}
                          </Table.Td>
                          <Table.Td>
                            <Button
                              size="compact-xs"
                              variant="light"
                              disabled={
                                isPicked("handbook", row.id) ||
                                value.length >= maxAttachments
                              }
                              onClick={() => addHandbook(row)}
                            >
                              {isPicked("handbook", row.id)
                                ? t("portal.news_attachment_added")
                                : t("portal.news_add_document")}
                            </Button>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                      {!searchingHandbook &&
                      handbookFolderId === HANDBOOK_ROOT &&
                      sortedFolders.length === 0 &&
                      looseCount === 0 ? (
                        <Table.Tr>
                          <Table.Td colSpan={3}>
                            <Text size="sm" c="dimmed" p="xs">
                              {t("handbook.empty")}
                            </Text>
                          </Table.Td>
                        </Table.Tr>
                      ) : null}
                      {handbookRows.length === 0 &&
                      (searchingHandbook || handbookFolderId !== HANDBOOK_ROOT) ? (
                        <Table.Tr>
                          <Table.Td colSpan={3}>
                            <Text size="sm" c="dimmed" p="xs">
                              {searchingHandbook
                                ? t("portal.news_handbook_search_empty")
                                : t("handbook.folder_empty")}
                            </Text>
                          </Table.Td>
                        </Table.Tr>
                      ) : null}
                    </Table.Tbody>
                  </Table>
                </ScrollArea>
              )}
            </Paper>
          </>
        )}
        <Title order={6}>{t("portal.news_selected_attachments")}</Title>
        {value.length === 0 ? (
          <Text size="sm" c="dimmed">
            {t("portal.news_no_attachments_selected")}
          </Text>
        ) : (
          <Group gap="xs" wrap="wrap">
            {value.map(att => (
              <Button
                key={`${att.source}:${att.id}`}
                size="compact-xs"
                variant="default"
                onClick={() =>
                  onChange(
                    value.filter(
                      item => item.source !== att.source || item.id !== att.id
                    )
                  )
                }
              >
                {pickLabel(att)} ×
              </Button>
            ))}
          </Group>
        )}
        <Group justify="flex-end">
          <Button onClick={onClose}>{t("common.close")}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
