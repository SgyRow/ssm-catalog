import NewsAttachmentPickerModal, {
  type AttachmentPick
} from "@/features/portal/components/NewsAttachmentPickerModal"
import {
  useCreatePortalNewsMutation,
  useDeletePortalNewsMutation,
  useGetPortalFeedCategoriesQuery,
  useGetPortalFeedQuery,
  useGetPortalRootQuery,
  useSetPortalNewsPinMutation,
  useUpdatePortalNewsMutation,
  type PortalFeedSection,
  type PortalNewsItem
} from "@/features/portal/portalApiSlice"
import {
  newsAttachmentLabel,
  newsAttachmentPath
} from "@/features/portal/newsAttachment"
import {makePortalDocumentNavState} from "@/features/portal/portalNavState"
import {PORTAL_FEED_MANAGE, PORTAL_FEED_VIEW, PORTAL_VIEW} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"
import type {UserDetails} from "@/types"
import {formatApiDateTime} from "@/utils/formatDateTime"
import {
  ActionIcon,
  Anchor,
  Autocomplete,
  Badge,
  Button,
  Chip,
  Group,
  Loader,
  Modal,
  Pagination,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip
} from "@mantine/core"
import {DatePickerInput, type DateValue} from "@mantine/dates"
import {useDisclosure} from "@mantine/hooks"
import {notifications} from "@mantine/notifications"
import {
  IconBookmark,
  IconBookmarkFilled,
  IconEdit,
  IconNews,
  IconPaperclip,
  IconPin,
  IconPinnedOff,
  IconPlus,
  IconTrash
} from "@tabler/icons-react"
import {useEffect, useMemo, useState} from "react"
import {useSelector} from "react-redux"
import {Link, useSearchParams} from "react-router-dom"
import {useTranslation} from "react-i18next"

import classes from "@/components/ViewportPage.module.css"

const PLACEMENT_PRESETS = [7, 30, 90, 365]

function asDate(value: DateValue): Date | null {
  if (!value) {
    return null
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number)
    return new Date(year, month - 1, day)
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function endOfLocalDay(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
}

function presetExpiry(days: number): Date {
  const day = new Date()
  day.setDate(day.getDate() + days)
  return endOfLocalDay(day)
}

function toDayValue(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

export default function PortalFeedPage() {
  const {t} = useTranslation()
  const user = useSelector(selectCurrentUser) as UserDetails | null
  const scopes = user?.scopes ?? []
  const canView = scopes.includes(PORTAL_FEED_VIEW)
  const canManage = scopes.includes(PORTAL_FEED_MANAGE)
  const canBrowsePortal = scopes.includes(PORTAL_VIEW)

  const {data: portalRoot} = useGetPortalRootQuery(undefined, {
    skip: !canView || !canBrowsePortal
  })

  const documentNavState = useMemo(
    () => (portalRoot ? makePortalDocumentNavState(portalRoot) : null),
    [portalRoot]
  )

  const [searchParams] = useSearchParams()
  const focusNews = searchParams.get("news")
  const [page, setPage] = useState(1)
  const [section, setSection] = useState<PortalFeedSection>(() =>
    searchParams.get("section") === "archive" ? "archive" : "active"
  )
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const pageSize = 15

  useEffect(() => {
    if (!focusNews) {
      return
    }
    const next = searchParams.get("section")
    if (next === "archive" || next === "active") {
      setSection(next)
      setPage(1)
      setCategoryFilter(null)
    }
  }, [focusNews, searchParams])

  const {data, isLoading, error, refetch} = useGetPortalFeedQuery(
    {
      page,
      page_size: pageSize,
      category: categoryFilter ?? undefined,
      section,
      order: "personal"
    },
    {skip: !canView}
  )
  const {data: categories} = useGetPortalFeedCategoriesQuery(
    {section},
    {skip: !canView}
  )

  const [createNews, {isLoading: creating}] = useCreatePortalNewsMutation()
  const [updateNews, {isLoading: updating}] = useUpdatePortalNewsMutation()
  const [setMyPin] = useSetPortalNewsPinMutation()
  const [deleteNews, {isLoading: isDeleting}] = useDeletePortalNewsMutation()

  const [editorOpen, editorHandlers] = useDisclosure(false)
  const [pickOpen, pickHandlers] = useDisclosure(false)
  const [editing, setEditing] = useState<PortalNewsItem | null>(null)
  const [formTitle, setFormTitle] = useState("")
  const [formBody, setFormBody] = useState("")
  const [formCategory, setFormCategory] = useState("")
  const [formPinned, setFormPinned] = useState(false)
  const [formExpires, setFormExpires] = useState<DateValue>(
    toDayValue(presetExpiry(30))
  )
  const [archiveNowAt, setArchiveNowAt] = useState<Date | null>(null)
  const [attachmentPick, setAttachmentPick] = useState<AttachmentPick[]>([])

  const [deleteTarget, setDeleteTarget] = useState<PortalNewsItem | null>(null)

  const openCreate = () => {
    setEditing(null)
    setFormTitle("")
    setFormBody("")
    setFormCategory("")
    setFormPinned(false)
    setFormExpires(toDayValue(presetExpiry(30)))
    setArchiveNowAt(null)
    setAttachmentPick([])
    editorHandlers.open()
  }

  const openEdit = (item: PortalNewsItem) => {
    setEditing(item)
    setFormTitle(item.title)
    setFormBody(item.body)
    setFormCategory(item.category ?? "")
    setFormPinned(Boolean(item.is_pinned))
    setFormExpires(
      item.expires_at ? toDayValue(new Date(item.expires_at)) : null
    )
    setArchiveNowAt(null)
    setAttachmentPick(
      (item.attachments ?? []).flatMap(att => {
        if (att.handbook_article_id) {
          return [
            {
              source: "handbook" as const,
              id: att.handbook_article_id,
              title: att.title,
              ctype: att.ctype
            }
          ]
        }
        if (att.node_id) {
          return [
            {
              source: "node" as const,
              id: att.node_id,
              title: att.title,
              ctype: att.ctype
            }
          ]
        }
        return []
      })
    )
    editorHandlers.open()
  }

  const closeEditor = () => {
    editorHandlers.close()
    setEditing(null)
  }

  const handleSave = async () => {
    const title = formTitle.trim()
    if (!title) {
      return
    }
    const expiresDate = archiveNowAt
      ? archiveNowAt
      : (() => {
          const day = asDate(formExpires)
          return day ? endOfLocalDay(day) : null
        })()
    if (!expiresDate || Number.isNaN(expiresDate.getTime())) {
      notifications.show({
        title: t("portal.news_expires_required"),
        color: "red"
      })
      return
    }
    const attachments = attachmentPick.map(item =>
      item.source === "handbook"
        ? {handbook_article_id: item.id}
        : {node_id: item.id}
    )
    const category = formCategory.trim() || null
    const expires_at = expiresDate.toISOString()
    try {
      if (editing) {
        await updateNews({
          id: editing.id,
          title,
          body: formBody,
          category,
          is_pinned: formPinned,
          expires_at,
          attachments
        }).unwrap()
      } else {
        await createNews({
          title,
          body: formBody,
          category,
          is_pinned: formPinned,
          expires_at,
          attachments
        }).unwrap()
      }
    } catch {
      notifications.show({
        title: t("portal.news_save_error"),
        color: "red"
      })
      return
    }
    closeEditor()
    void refetch()
  }

  const handleDelete = async () => {
    if (!deleteTarget) {
      return
    }
    await deleteNews(deleteTarget.id).unwrap()
    setDeleteTarget(null)
    void refetch()
  }

  const handleTogglePin = async (item: PortalNewsItem) => {
    try {
      await updateNews({
        id: item.id,
        is_pinned: !item.is_pinned
      }).unwrap()
      void refetch()
    } catch {
      notifications.show({
        title: t("portal.news_pin_error"),
        color: "red"
      })
    }
  }

  const handleToggleMyPin = async (item: PortalNewsItem) => {
    try {
      await setMyPin({id: item.id, pinned: !item.pinned_by_me}).unwrap()
      void refetch()
    } catch {
      notifications.show({
        title: t("portal.news_pin_error"),
        color: "red"
      })
    }
  }

  const onSection = (value: string) => {
    setSection(value as PortalFeedSection)
    setCategoryFilter(null)
    setPage(1)
  }

  const onCategoryChip = (value: string | null) => {
    setCategoryFilter(value)
    setPage(1)
  }

  useEffect(() => {
    if (!focusNews || !(data?.items ?? []).some(row => row.id === focusNews)) {
      return
    }
    document.getElementById(`news-${focusNews}`)?.scrollIntoView({
      block: "center"
    })
  }, [focusNews, data])

  if (!canView) {
    return (
      <Text p="md" c="dimmed">
        {t("portal.feed_forbidden")}
      </Text>
    )
  }

  if (isLoading) {
    return <Loader />
  }

  if (error || !data) {
    return (
      <Text p="md" c="red">
        {t("portal.feed_load_error")}
      </Text>
    )
  }

  const rows = data.items ?? []
  const numPages = data.num_pages ?? 1
  const busy = creating || updating

  return (
    <div className={classes.page}>
    <Stack className={classes.scroll} p="md" gap="lg">
      <Paper withBorder p="md" radius="md" shadow="xs">
        <Group justify="space-between" align="center" wrap="wrap" gap="md">
          <Group gap="sm" align="center" wrap="wrap">
            <IconNews size={26} aria-hidden />
            <Title order={3}>{t("portal.feed_title")}</Title>
          </Group>
          {canManage ? (
            <Button leftSection={<IconPlus size={18} />} onClick={openCreate}>
              {t("portal.news_new")}
            </Button>
          ) : null}
        </Group>
        <SegmentedControl
          mt="md"
          value={section}
          onChange={onSection}
          data={[
            {value: "active", label: t("portal.news_section_active")},
            {value: "archive", label: t("portal.news_section_archive")}
          ]}
        />
        {(categories ?? []).length > 0 ? (
          <Group gap="xs" mt="md" wrap="wrap">
            <Chip
              checked={categoryFilter == null}
              onChange={() => onCategoryChip(null)}
              variant="outline"
            >
              {t("portal.news_category_all")}
            </Chip>
            {(categories ?? []).map(cat => (
              <Chip
                key={cat}
                checked={categoryFilter === cat}
                onChange={() =>
                  onCategoryChip(categoryFilter === cat ? null : cat)
                }
                variant="outline"
              >
                {cat}
              </Chip>
            ))}
          </Group>
        ) : null}
      </Paper>

      {rows.length === 0 ? (
        <Paper withBorder p="lg">
          <Text c="dimmed">
            {t(
              section === "archive"
                ? "portal.feed_archive_empty"
                : "portal.feed_empty"
            )}
          </Text>
        </Paper>
      ) : (
        <Stack gap="md">
          {rows.map(item => (
            <Paper id={`news-${item.id}`} key={item.id} withBorder p="md" shadow="xs">
              <Group justify="space-between" align="flex-start" wrap="nowrap">
                <Stack gap={6} style={{flex: 1, minWidth: 0}}>
                  <Group gap="xs" wrap="wrap">
                    <Title order={4}>{item.title}</Title>
                    {item.is_pinned ? (
                      <Badge
                        variant="light"
                        leftSection={<IconPin size={12} />}
                      >
                        {t("portal.news_pinned_global")}
                      </Badge>
                    ) : null}
                    {item.pinned_by_me ? (
                      <Badge
                        variant="light"
                        color="yellow"
                        leftSection={<IconBookmark size={12} />}
                      >
                        {t("portal.news_pinned_mine")}
                      </Badge>
                    ) : null}
                    {item.is_archived ? (
                      <Badge variant="outline" color="gray">
                        {t("portal.news_archived_badge")}
                      </Badge>
                    ) : null}
                    {item.category ? (
                      <Badge variant="outline">{item.category}</Badge>
                    ) : null}
                  </Group>
                  <Text size="sm" c="dimmed">
                    {formatApiDateTime(item.created_at)}
                    {item.author_username
                      ? ` · ${t("portal.feed_author")}: ${item.author_username}`
                      : null}
                    {item.expires_at
                      ? ` · ${t(
                          item.is_archived
                            ? "portal.news_expired"
                            : "portal.news_until",
                          {date: formatApiDateTime(item.expires_at)}
                        )}`
                      : ` · ${t("portal.news_no_expiry")}`}
                  </Text>
                  <Text size="sm" style={{whiteSpace: "pre-wrap"}}>
                    {item.body || "—"}
                  </Text>
                  {(item.attachments ?? []).length > 0 ? (
                    <Stack gap={4} mt="xs">
                      <Text size="sm" fw={600}>
                        {t("portal.news_attachments")}
                      </Text>
                      <Stack gap={4}>
                        {(item.attachments ?? []).map(att => {
                          const href = newsAttachmentPath(att)
                          const label = newsAttachmentLabel(att)
                          const key = att.handbook_article_id ?? att.node_id ?? label
                          if (!href || (att.node_id && !documentNavState)) {
                            return (
                              <Text key={key} size="sm">
                                {label}
                              </Text>
                            )
                          }
                          return (
                            <Anchor
                              key={key}
                              component={Link}
                              to={href}
                              state={att.node_id ? documentNavState : undefined}
                              size="sm"
                            >
                              {label}
                            </Anchor>
                          )
                        })}
                      </Stack>
                    </Stack>
                  ) : null}
                </Stack>
                <Group gap="xs" wrap="nowrap">
                    <Tooltip
                      label={
                        item.pinned_by_me
                          ? t("portal.news_unpin_mine")
                          : t("portal.news_pin_mine")
                      }
                    >
                      <ActionIcon
                        variant={item.pinned_by_me ? "filled" : "default"}
                        color={item.pinned_by_me ? "yellow" : undefined}
                        aria-label={
                          item.pinned_by_me
                            ? t("portal.news_unpin_mine")
                            : t("portal.news_pin_mine")
                        }
                        onClick={() => void handleToggleMyPin(item)}
                      >
                        {item.pinned_by_me ? (
                          <IconBookmarkFilled size={16} />
                        ) : (
                          <IconBookmark size={16} />
                        )}
                      </ActionIcon>
                    </Tooltip>
                {canManage ? (
                  <>
                    <Tooltip
                      label={
                        item.is_pinned
                          ? t("portal.news_unpin_global")
                          : t("portal.news_pin_global")
                      }
                    >
                      <ActionIcon
                        variant={item.is_pinned ? "filled" : "default"}
                        aria-label={
                          item.is_pinned
                            ? t("portal.news_unpin_global")
                            : t("portal.news_pin_global")
                        }
                        onClick={() => void handleTogglePin(item)}
                      >
                        {item.is_pinned ? (
                          <IconPinnedOff size={16} />
                        ) : (
                          <IconPin size={16} />
                        )}
                      </ActionIcon>
                    </Tooltip>
                    <Button
                      variant="default"
                      size="compact-sm"
                      leftSection={<IconEdit size={16} />}
                      onClick={() => openEdit(item)}
                    >
                      {t("common.edit")}
                    </Button>
                    <Button
                      variant="light"
                      color="red"
                      size="compact-sm"
                      leftSection={<IconTrash size={16} />}
                      loading={isDeleting}
                      onClick={() => setDeleteTarget(item)}
                    >
                      {t("common.delete")}
                    </Button>
                  </>
                ) : null}
                </Group>
              </Group>
            </Paper>
          ))}
        </Stack>
      )}

      {numPages > 1 ? (
        <Pagination
          total={numPages}
          value={page}
          onChange={setPage}
          mt="sm"
        />
      ) : null}

      <Modal
        opened={editorOpen}
        onClose={closeEditor}
        title={editing ? t("portal.news_edit") : t("portal.news_new")}
        size="lg"
      >
        <Stack gap="sm">
          <TextInput
            label={t("portal.news_title")}
            value={formTitle}
            onChange={e => setFormTitle(e.currentTarget.value)}
            required
          />
          <Autocomplete
            label={t("portal.news_category")}
            placeholder={t("portal.news_category_placeholder")}
            data={categories ?? []}
            value={formCategory}
            onChange={setFormCategory}
          />
          <DatePickerInput
            label={t("portal.news_expires")}
            description={t("portal.news_expires_hint")}
            value={formExpires}
            onChange={value => {
              setArchiveNowAt(null)
              setFormExpires(value)
            }}
            required
            clearable={false}
          />
          <Group gap="xs">
            {PLACEMENT_PRESETS.map(days => (
              <Button
                key={days}
                variant="default"
                size="compact-sm"
                onClick={() => {
                  setArchiveNowAt(null)
                  setFormExpires(toDayValue(presetExpiry(days)))
                }}
              >
                {t("portal.news_preset_days", {count: days})}
              </Button>
            ))}
            {editing ? (
              <Button
                variant="light"
                color="gray"
                size="compact-sm"
                onClick={() => {
                  const past = new Date(Date.now() - 60_000)
                  setArchiveNowAt(past)
                  setFormExpires(toDayValue(past))
                }}
              >
                {t("portal.news_archive_now")}
              </Button>
            ) : null}
          </Group>
          <Switch
            label={t("portal.news_pin_global")}
            checked={formPinned}
            onChange={e => setFormPinned(e.currentTarget.checked)}
          />
          <Textarea
            label={t("portal.news_body")}
            value={formBody}
            onChange={e => setFormBody(e.currentTarget.value)}
            minRows={6}
            autosize
            maxRows={20}
          />
          {canManage ? (
            <Stack gap="xs">
              <Text size="sm" fw={500}>
                {t("portal.news_attachments")}
              </Text>
              <Group gap="xs">
                <Button
                  variant="light"
                  size="compact-sm"
                  leftSection={<IconPaperclip size={16} />}
                  onClick={pickHandlers.open}
                >
                  {t("portal.news_manage_attachments")}
                </Button>
                <Text size="xs" c="dimmed">
                  {attachmentPick.length > 0
                    ? t("portal.news_attachments_count", {
                        count: attachmentPick.length
                      })
                    : t("portal.news_no_attachments_selected")}
                </Text>
              </Group>
            </Stack>
          ) : null}
          <Group justify="flex-end" mt="sm">
            <Button variant="default" onClick={closeEditor}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void handleSave()} loading={busy}>
              {t("common.save")}
            </Button>
          </Group>
        </Stack>
      </Modal>

      {canManage ? (
        <NewsAttachmentPickerModal
          opened={pickOpen}
          onClose={pickHandlers.close}
          portalRoot={canBrowsePortal ? (portalRoot ?? null) : null}
          value={attachmentPick}
          onChange={setAttachmentPick}
        />
      ) : null}

      <Modal
        opened={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title={t("portal.news_delete_title")}
      >
        <Stack gap="md">
          <Text size="sm">{t("portal.news_delete_confirm")}</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setDeleteTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button color="red" onClick={() => void handleDelete()}>
              {t("common.delete")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
    </div>
  )
}
