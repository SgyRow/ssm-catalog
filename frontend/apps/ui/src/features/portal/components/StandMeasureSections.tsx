import {useAddNewFolderMutation} from "@/features/nodes/apiSlice"
import {useGetPortalNodesQuery} from "@/features/portal/portalApiSlice"
import type {PortalDocumentNavState} from "@/features/portal/portalNavState"
import classes from "@/features/portal/catalogPage.module.css"
import {formatNodeDisplayTitle} from "@/utils"
import type {NodeType} from "@/types"
import {
  Accordion,
  Anchor,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Text,
  TextInput,
  ThemeIcon
} from "@mantine/core"
import {notifications} from "@mantine/notifications"
import {
  IconChevronRight,
  IconFile,
  IconFolder,
  IconFolderPlus
} from "@tabler/icons-react"
import {useState} from "react"
import {Link} from "react-router-dom"
import {useTranslation} from "react-i18next"

function DocumentRow({
  row,
  documentNavState
}: {
  row: NodeType
  documentNavState: PortalDocumentNavState | null
}) {
  return (
    <Paper withBorder p="sm" radius="md" shadow="xs" className={classes.item}>
      <Anchor
        component={Link}
        to={`/document/${row.id}`}
        state={documentNavState ?? undefined}
        underline="never"
        c="var(--mantine-color-text)"
        display="block"
      >
        <Group wrap="nowrap" gap="md" align="flex-start">
          <ThemeIcon variant="light" color="gray" size="lg" radius="md" aria-hidden>
            <IconFile size={20} stroke={1.5} />
          </ThemeIcon>
          <Text fw={500} size="md" className={classes.itemTitle}>
            {formatNodeDisplayTitle(row.title, row.ctype)}
          </Text>
        </Group>
      </Anchor>
    </Paper>
  )
}

function SectionFolder({
  folder,
  documentNavState,
  open
}: {
  folder: NodeType
  documentNavState: PortalDocumentNavState | null
  open: boolean
}) {
  const {t} = useTranslation()
  const [openChildIds, setOpenChildIds] = useState<string[]>([])
  const {currentData: data, isFetching} = useGetPortalNodesQuery(
    {
      parentId: folder.id,
      page_size: 500
    },
    {skip: !open}
  )
  const children = [...(data?.items ?? [])].sort((a, b) =>
    a.title.localeCompare(b.title, "ru")
  )
  const folders = children.filter(item => item.ctype === "folder")
  const documents = children.filter(item => item.ctype === "document")

  return (
    <Accordion.Item value={folder.id}>
      <Accordion.Control>
        <Group gap="sm" wrap="nowrap">
          <ThemeIcon variant="light" color="yellow" size="sm" radius="md" aria-hidden>
            <IconFolder size={14} stroke={1.5} />
          </ThemeIcon>
          <Text size="sm" fw={600}>
            {folder.title}
          </Text>
        </Group>
      </Accordion.Control>
      <Accordion.Panel>
        {open && isFetching && !data ? (
          <Loader size="sm" my="xs" />
        ) : children.length === 0 ? (
          <Text size="sm" c="dimmed">
            {t("portal.folder_empty")}
          </Text>
        ) : (
          <Stack gap="xs">
            {folders.length > 0 ? (
              <Accordion
                multiple
                chevronPosition="left"
                variant="separated"
                value={openChildIds}
                onChange={setOpenChildIds}
              >
                {folders.map(child => (
                  <SectionFolder
                    key={child.id}
                    folder={child}
                    documentNavState={documentNavState}
                    open={openChildIds.includes(child.id)}
                  />
                ))}
              </Accordion>
            ) : null}
            {documents.map(row => (
              <DocumentRow
                key={row.id}
                row={row}
                documentNavState={documentNavState}
              />
            ))}
          </Stack>
        )}
      </Accordion.Panel>
    </Accordion.Item>
  )
}

export default function StandMeasureSections({
  items,
  parentId,
  canCreate,
  documentNavState
}: {
  items: NodeType[]
  parentId: string
  canCreate: boolean
  documentNavState: PortalDocumentNavState | null
}) {
  const {t} = useTranslation()
  const [opened, setOpened] = useState(false)
  const [openFolderIds, setOpenFolderIds] = useState<string[]>([])
  const [title, setTitle] = useState("")
  const [addNewFolder, {isLoading}] = useAddNewFolderMutation()

  const folders = items
    .filter(item => item.ctype === "folder")
    .sort((a, b) => a.title.localeCompare(b.title, "ru"))
  const documents = items.filter(item => item.ctype !== "folder")

  const onCreate = async () => {
    const next = title.trim()
    if (!next) {
      return
    }
    try {
      await addNewFolder({
        title: next,
        parent_id: parentId,
        ctype: "folder"
      }).unwrap()
      setTitle("")
      setOpened(false)
      notifications.show({
        color: "green",
        message: t("portal.stands_section_created")
      })
    } catch {
      notifications.show({
        color: "red",
        message: t("portal.stands_section_error")
      })
    }
  }

  return (
    <Stack gap="sm" className={classes.list}>
      {canCreate ? (
        <Group justify="flex-end">
          <Button
            variant="light"
            leftSection={<IconFolderPlus size={16} />}
            onClick={() => {
              setTitle("")
              setOpened(true)
            }}
          >
            {t("portal.stands_add_section")}
          </Button>
        </Group>
      ) : null}
      {folders.length === 0 && documents.length === 0 ? (
        <Paper withBorder p="xl" radius="md">
          <Text c="dimmed" ta="center">
            {t("portal.folder_empty")}
          </Text>
        </Paper>
      ) : (
        <>
          {folders.length > 0 ? (
            <Accordion
              multiple
              chevronPosition="left"
              variant="separated"
              value={openFolderIds}
              onChange={setOpenFolderIds}
            >
              {folders.map(folder => (
                <SectionFolder
                  key={folder.id}
                  folder={folder}
                  documentNavState={documentNavState}
                  open={openFolderIds.includes(folder.id)}
                />
              ))}
            </Accordion>
          ) : null}
          {documents.map(row => (
            <Paper
              key={row.id}
              withBorder
              p="sm"
              radius="md"
              shadow="xs"
              className={classes.item}
            >
              <Anchor
                component={Link}
                to={
                  row.ctype === "folder"
                    ? `/portal/folder/${row.id}`
                    : `/document/${row.id}`
                }
                state={row.ctype === "folder" ? undefined : documentNavState ?? undefined}
                underline="never"
                c="var(--mantine-color-text)"
                display="block"
              >
                <Group wrap="nowrap" gap="md" justify="space-between" align="flex-start">
                  <Group wrap="nowrap" gap="md" align="flex-start" style={{flex: 1, minWidth: 0}}>
                    <ThemeIcon
                      variant="light"
                      color={row.ctype === "folder" ? "yellow" : "gray"}
                      size="lg"
                      radius="md"
                      aria-hidden
                    >
                      {row.ctype === "folder" ? (
                        <IconFolder size={20} stroke={1.5} />
                      ) : (
                        <IconFile size={20} stroke={1.5} />
                      )}
                    </ThemeIcon>
                    <Text fw={500} size="md" className={classes.itemTitle}>
                      {formatNodeDisplayTitle(row.title, row.ctype)}
                    </Text>
                  </Group>
                  <IconChevronRight
                    size={18}
                    stroke={1.5}
                    color="var(--mantine-color-dimmed)"
                    style={{flexShrink: 0, marginTop: 4}}
                    aria-hidden
                  />
                </Group>
              </Anchor>
            </Paper>
          ))}
        </>
      )}
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={t("portal.stands_add_section")}
      >
        <Stack>
          <TextInput
            label={t("portal.stands_section_name")}
            placeholder={t("portal.stands_section_placeholder")}
            value={title}
            onChange={event => setTitle(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === "Enter") {
                event.preventDefault()
                void onCreate()
              }
            }}
            data-autofocus
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setOpened(false)}>
              {t("common.cancel")}
            </Button>
            <Button loading={isLoading} disabled={!title.trim()} onClick={() => void onCreate()}>
              {t("portal.stands_section_submit")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  )
}
