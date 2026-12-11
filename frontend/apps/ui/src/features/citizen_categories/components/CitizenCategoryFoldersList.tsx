import {
  ActionIcon,
  Anchor,
  Button,
  Group,
  Loader,
  Modal,
  MultiSelect,
  Paper,
  Stack,
  Text,
  ThemeIcon,
  Tooltip
} from "@mantine/core"
import {useDisclosure} from "@mantine/hooks"
import {notifications} from "@mantine/notifications"
import {IconChevronRight, IconFolder, IconPlus, IconX} from "@tabler/icons-react"
import {useMemo, useState} from "react"
import {useTranslation} from "react-i18next"
import {Link} from "react-router-dom"

import {useAppSelector} from "@/app/hooks"
import {
  useGetCitizenCategoryFoldersQuery,
  useLinkCitizenCategoryFoldersMutation,
  useListLinkableMspsQuery,
  useUnlinkCitizenCategoryFolderMutation
} from "@/features/citizen_categories/citizenCategoriesApiSlice"
import {CITIZEN_CATEGORY_UPDATE} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"

type Props = {
  categoryId: string
}

export default function CitizenCategoryFoldersList({categoryId}: Props) {
  const {t} = useTranslation()
  const user = useAppSelector(selectCurrentUser)
  const canUpdate = (user?.scopes ?? []).includes(CITIZEN_CATEGORY_UPDATE)
  const {data, isLoading, isError} = useGetCitizenCategoryFoldersQuery(categoryId)
  const [addOpened, {open: openAdd, close: closeAdd}] = useDisclosure(false)
  const [removeTarget, setRemoveTarget] = useState<{
    nodeId: string
    title: string
  } | null>(null)
  const [unlink, unlinkState] = useUnlinkCitizenCategoryFolderMutation()

  const folders = data ?? []

  const onRemove = async () => {
    if (!removeTarget) {
      return
    }
    try {
      await unlink({
        categoryId,
        nodeId: removeTarget.nodeId
      }).unwrap()
      setRemoveTarget(null)
    } catch {
      notifications.show({
        message: t("citizen_categories.msp_save_error"),
        color: "red"
      })
    }
  }

  if (isLoading) {
    return <Loader p="md" />
  }

  if (isError) {
    return (
      <Text p="md" c="dimmed">
        {t("citizen_categories.load_error")}
      </Text>
    )
  }

  return (
    <Stack gap="sm">
      {canUpdate ? (
        <Group justify="flex-end">
          <Button
            leftSection={<IconPlus size={16} />}
            onClick={openAdd}
          >
            {t("citizen_categories.add_msp")}
          </Button>
        </Group>
      ) : null}

      {folders.length === 0 ? (
        <Paper withBorder p="xl" radius="md">
          <Text c="dimmed" ta="center">
            {t("citizen_categories.folders_empty")}
          </Text>
        </Paper>
      ) : (
        folders.map(row => (
          <Paper
            key={row.node_id}
            withBorder
            p="sm"
            radius="md"
            shadow="xs"
            styles={{
              root: {
                transition: "background-color 120ms ease",
                "&:hover": {
                  backgroundColor: "var(--mantine-color-default-hover)"
                }
              }
            }}
          >
            <Group wrap="nowrap" gap="sm" justify="space-between">
              <Anchor
                component={Link}
                to={`/portal/folder/${row.node_id}`}
                underline="never"
                c="var(--mantine-color-text)"
                display="block"
                style={{minWidth: 0, flex: 1}}
              >
                <Group wrap="nowrap" gap="md" justify="space-between">
                  <Group wrap="nowrap" gap="md" style={{minWidth: 0}}>
                    <ThemeIcon
                      variant="light"
                      color="yellow"
                      size="lg"
                      radius="md"
                      aria-hidden
                    >
                      <IconFolder size={20} stroke={1.5} />
                    </ThemeIcon>
                    <Text fw={500} size="md" truncate="end">
                      {row.title}
                    </Text>
                  </Group>
                  <IconChevronRight
                    size={18}
                    stroke={1.5}
                    color="var(--mantine-color-dimmed)"
                    style={{flexShrink: 0}}
                    aria-hidden
                  />
                </Group>
              </Anchor>
              {canUpdate ? (
                <Tooltip label={t("citizen_categories.remove_msp")} withArrow>
                  <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label={t("citizen_categories.remove_msp")}
                    onClick={() =>
                      setRemoveTarget({nodeId: row.node_id, title: row.title})
                    }
                  >
                    <IconX size={18} stroke={1.5} />
                  </ActionIcon>
                </Tooltip>
              ) : null}
            </Group>
          </Paper>
        ))
      )}

      {canUpdate ? (
        <AddMspModal
          opened={addOpened}
          onClose={closeAdd}
          categoryId={categoryId}
          linkedNodeIds={folders.map(row => row.node_id)}
        />
      ) : null}

      <Modal
        opened={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        title={t("citizen_categories.remove_msp_title")}
      >
        <Text size="sm">
          {t("citizen_categories.remove_msp_confirm", {
            title: removeTarget?.title ?? ""
          })}
        </Text>
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={() => setRemoveTarget(null)}>
            {t("common.cancel")}
          </Button>
          <Button color="red" loading={unlinkState.isLoading} onClick={onRemove}>
            {t("citizen_categories.remove_msp_action")}
          </Button>
        </Group>
      </Modal>
    </Stack>
  )
}

function AddMspModal({
  opened,
  onClose,
  categoryId,
  linkedNodeIds
}: {
  opened: boolean
  onClose: () => void
  categoryId: string
  linkedNodeIds: string[]
}) {
  const {t} = useTranslation()
  const [selected, setSelected] = useState<string[]>([])
  const {data: msps, isLoading} = useListLinkableMspsQuery(undefined, {
    skip: !opened
  })
  const [link, linkState] = useLinkCitizenCategoryFoldersMutation()

  const linked = useMemo(() => new Set(linkedNodeIds), [linkedNodeIds])
  const options = useMemo(
    () =>
      (msps ?? [])
        .filter(msp => !linked.has(msp.node_id))
        .map(msp => ({
          value: msp.node_id,
          label: msp.msp_type_name
            ? `${msp.title} — ${msp.msp_type_name}`
            : msp.title
        })),
    [msps, linked]
  )

  const close = () => {
    setSelected([])
    onClose()
  }

  const onSubmit = async () => {
    if (selected.length === 0) {
      return
    }
    try {
      await link({categoryId, nodeIds: selected}).unwrap()
      close()
    } catch {
      notifications.show({
        message: t("citizen_categories.msp_save_error"),
        color: "red"
      })
    }
  }

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t("citizen_categories.add_msp_title")}
    >
      <Text size="sm" c="dimmed" mb="sm">
        {t("citizen_categories.add_msp_hint")}
      </Text>
      {isLoading ? (
        <Loader size="sm" />
      ) : (
        <MultiSelect
          label={t("citizen_categories.add_msp_label")}
          data={options}
          value={selected}
          onChange={setSelected}
          searchable
          clearable
          nothingFoundMessage={t("citizen_categories.msp_catalog_empty")}
          disabled={options.length === 0}
          placeholder={
            options.length === 0
              ? t("citizen_categories.msp_catalog_empty")
              : undefined
          }
        />
      )}
      <Group justify="flex-end" mt="md">
        <Button variant="default" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button
          onClick={onSubmit}
          loading={linkState.isLoading}
          disabled={selected.length === 0}
        >
          {t("common.save")}
        </Button>
      </Group>
    </Modal>
  )
}
