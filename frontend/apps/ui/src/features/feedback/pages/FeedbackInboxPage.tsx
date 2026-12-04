import classes from "@/features/feedback/FeedbackInbox.module.css"
import FeedbackThreadView from "@/features/feedback/components/FeedbackThreadView"
import {
  useArchiveFeedbackThreadMutation,
  useArchiveFeedbackWishMutation,
  useDeleteFeedbackMessageMutation,
  useDeleteFeedbackThreadMutation,
  useDeleteFeedbackWishMutation,
  useGetFeedbackThreadQuery,
  useGetFeedbackThreadsQuery,
  useGetFeedbackWishQuery,
  useGetFeedbackWishesQuery,
  useReplyFeedbackThreadMutation
} from "@/features/feedback/feedbackApiSlice"
import {FEEDBACK_MANAGE} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"
import type {UserDetails} from "@/types"
import {formatApiDateTimeCompact} from "@/utils/formatDateTime"
import {
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  SegmentedControl,
  Tabs,
  Text,
  Title
} from "@mantine/core"
import {notifications} from "@mantine/notifications"
import {IconCheck, IconTrash} from "@tabler/icons-react"
import {useEffect, useState} from "react"
import {useTranslation} from "react-i18next"
import {useSelector} from "react-redux"
import {useSearchParams} from "react-router-dom"

import AccessForbidden from "@/pages/errors/AccessForbidden"

export default function FeedbackInboxPage() {
  const {t} = useTranslation()
  const user = useSelector(selectCurrentUser) as UserDetails | null
  const canManage =
    Boolean(user?.is_superuser) ||
    (user?.scopes ?? []).includes(FEEDBACK_MANAGE)
  const [params, setParams] = useSearchParams()
  const selectedThreadId = params.get("thread")
  const selectedWishId = params.get("wish")
  const tab = selectedWishId || params.get("tab") === "wishes" ? "wishes" : "chats"
  const archiveView = params.get("archive") === "1"
  const {data: threads, isLoading} = useGetFeedbackThreadsQuery(undefined, {
    skip: !canManage,
    pollingInterval: canManage ? 8000 : 0
  })
  const {data: wishes, isLoading: wishesLoading} = useGetFeedbackWishesQuery(
    undefined,
    {
      skip: !canManage,
      pollingInterval: canManage ? 8000 : 0
    }
  )
  const {data: detail} = useGetFeedbackThreadQuery(selectedThreadId ?? "", {
    skip: !canManage || !selectedThreadId,
    pollingInterval: selectedThreadId ? 5000 : 0
  })
  const {data: wish} = useGetFeedbackWishQuery(selectedWishId ?? "", {
    skip: !canManage || !selectedWishId
  })
  const [reply, {isLoading: sending}] = useReplyFeedbackThreadMutation()
  const [deleteMessage, {isLoading: deletingMessage}] =
    useDeleteFeedbackMessageMutation()
  const [deleteThread, {isLoading: deletingThread}] =
    useDeleteFeedbackThreadMutation()
  const [deleteWish, {isLoading: deletingWish}] = useDeleteFeedbackWishMutation()
  const [archiveThread, {isLoading: archivingThread}] =
    useArchiveFeedbackThreadMutation()
  const [archiveWish, {isLoading: archivingWish}] =
    useArchiveFeedbackWishMutation()
  const deleting = deletingMessage || deletingThread || deletingWish
  const [pendingDelete, setPendingDelete] = useState<
    | {kind: "thread"; id: string}
    | {kind: "message"; id: string}
    | {kind: "wish"; id: string}
    | null
  >(null)

  useEffect(() => {
    if (tab === "wishes") {
      if (!selectedWishId || !wish) {
        return
      }
      if (Boolean(wish.archived_at) === archiveView) {
        return
      }
      const next = new URLSearchParams()
      next.set("tab", "wishes")
      next.set("wish", selectedWishId)
      if (wish.archived_at) {
        next.set("archive", "1")
      }
      setParams(next, {replace: true})
      return
    }
    if (!selectedThreadId || !detail) {
      return
    }
    if (Boolean(detail.archived_at) === archiveView) {
      return
    }
    const next = new URLSearchParams()
    next.set("thread", selectedThreadId)
    if (detail.archived_at) {
      next.set("archive", "1")
    }
    setParams(next, {replace: true})
  }, [
    archiveView,
    detail,
    selectedThreadId,
    selectedWishId,
    setParams,
    tab,
    wish
  ])

  if (!user) {
    return <Loader />
  }
  if (!canManage) {
    return <AccessForbidden />
  }
  if (isLoading || wishesLoading) {
    return <Loader />
  }

  const byNewest = (left: string, right: string) =>
    right.localeCompare(left)
  const items = [...(threads ?? [])]
    .filter(item => Boolean(item.archived_at) === archiveView)
    .sort((a, b) => byNewest(a.last_message_at, b.last_message_at))
  const wishItems = [...(wishes ?? [])]
    .filter(item => Boolean(item.archived_at) === archiveView)
    .sort((a, b) => byNewest(a.created_at, b.created_at))
  const unreadWishes = (wishes ?? []).filter(
    item => !item.archived_at && !item.read_at
  ).length

  const withArchive = (next: URLSearchParams) => {
    if (archiveView) {
      next.set("archive", "1")
    }
    return next
  }

  const setTab = (value: string | null) => {
    const next = new URLSearchParams()
    withArchive(next)
    if (value === "wishes") {
      next.set("tab", "wishes")
      if (selectedWishId) {
        next.set("wish", selectedWishId)
      }
    } else if (selectedThreadId) {
      next.set("thread", selectedThreadId)
    }
    setParams(next, {replace: true})
  }

  const setArchiveView = (archived: boolean) => {
    const next = new URLSearchParams()
    if (tab === "wishes") {
      next.set("tab", "wishes")
    }
    if (archived) {
      next.set("archive", "1")
    }
    setParams(next, {replace: true})
  }

  const markDone = (kind: "thread" | "wish", id: string) => {
    const task =
      kind === "thread" ? archiveThread(id).unwrap() : archiveWish(id).unwrap()
    void task
      .then(() => {
        const next = new URLSearchParams()
        next.set("archive", "1")
        if (kind === "wish") {
          next.set("tab", "wishes")
          next.set("wish", id)
        } else {
          next.set("thread", id)
        }
        setParams(next, {replace: true})
      })
      .catch(() => {
        notifications.show({
          message: t("feedback.mark_done_error"),
          color: "red"
        })
      })
  }

  return (
    <div className={classes.page}>
      <Title order={3}>{t("feedback.inbox")}</Title>
      <Tabs value={tab} onChange={setTab}>
        <Tabs.List>
          <Tabs.Tab value="chats">{t("feedback.inbox_chats")}</Tabs.Tab>
          <Tabs.Tab value="wishes">
            {t("feedback.tab_wish")}
            {unreadWishes > 0 ? (
              <Badge size="sm" circle ml={8}>
                {unreadWishes}
              </Badge>
            ) : null}
          </Tabs.Tab>
        </Tabs.List>
      </Tabs>
      <SegmentedControl
        value={archiveView ? "archive" : "active"}
        onChange={value => setArchiveView(value === "archive")}
        data={[
          {label: t("feedback.list_active"), value: "active"},
          {label: t("feedback.list_archive"), value: "archive"}
        ]}
      />
      {tab === "wishes" ? (
        <div className={classes.body}>
          <div className={classes.list}>
            {wishItems.length === 0 ? (
              <Text c="dimmed" p="md">
                {t(
                  archiveView
                    ? "feedback.inbox_wishes_archive_empty"
                    : "feedback.inbox_wishes_empty"
                )}
              </Text>
            ) : (
              wishItems.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={`${classes.item} ${item.id === selectedWishId ? classes.itemActive : ""}`}
                  onClick={() => {
                    const next = new URLSearchParams()
                    next.set("tab", "wishes")
                    next.set("wish", item.id)
                    setParams(withArchive(next), {replace: true})
                  }}
                >
                  <span className={classes.itemTitle}>
                    {item.subject}
                    {item.id !== selectedWishId && !item.read_at ? (
                      <Badge size="sm" circle>
                        1
                      </Badge>
                    ) : null}
                  </span>
                  <span className={classes.preview}>
                    {item.author_name}
                    {" · "}
                    {formatApiDateTimeCompact(item.created_at)}
                  </span>
                </button>
              ))
            )}
          </div>
          <div className={classes.chat}>
            {selectedWishId && wish ? (
              <div className={classes.wish}>
                <Group justify="space-between" wrap="nowrap" align="flex-start">
                  <Text fw={650}>{wish.subject}</Text>
                  <Group gap="xs" wrap="nowrap">
                    {wish.archived_at ? null : (
                      <Button
                        variant="light"
                        size="compact-sm"
                        leftSection={<IconCheck size={14} />}
                        loading={archivingWish}
                        onClick={() => markDone("wish", selectedWishId)}
                      >
                        {t("feedback.mark_done")}
                      </Button>
                    )}
                    <Button
                      variant="subtle"
                      color="red"
                      size="compact-sm"
                      leftSection={<IconTrash size={14} />}
                      onClick={() =>
                        setPendingDelete({kind: "wish", id: selectedWishId})
                      }
                    >
                      {t("feedback.delete_wish")}
                    </Button>
                  </Group>
                </Group>
                <Text size="sm" c="dimmed">
                  {wish.author_name}
                  {" · "}
                  {formatApiDateTimeCompact(wish.created_at)}
                  {wish.archived_at ? ` · ${t("feedback.archived_wish")}` : ""}
                </Text>
                <Text className={classes.wishBody}>{wish.body}</Text>
              </div>
            ) : (
              <Text c="dimmed" p="md">
                {t("feedback.inbox_pick_wish")}
              </Text>
            )}
          </div>
        </div>
      ) : (
        <div className={classes.body}>
          <div className={classes.list}>
            {items.length === 0 ? (
              <Text c="dimmed" p="md">
                {t(
                  archiveView
                    ? "feedback.inbox_archive_empty"
                    : "feedback.inbox_empty"
                )}
              </Text>
            ) : (
              items.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={`${classes.item} ${item.id === selectedThreadId ? classes.itemActive : ""}`}
                  onClick={() => {
                    const next = new URLSearchParams()
                    next.set("thread", item.id)
                    setParams(withArchive(next), {replace: true})
                  }}
                >
                  <span className={classes.itemTitle}>
                    {item.username}
                    {item.id !== selectedThreadId && item.unread_for_staff > 0 ? (
                      <Badge size="sm" circle>
                        {item.unread_for_staff}
                      </Badge>
                    ) : null}
                  </span>
                  <span className={classes.preview}>
                    {formatApiDateTimeCompact(item.last_message_at)}
                    {item.last_preview ? ` · ${item.last_preview}` : ""}
                  </span>
                </button>
              ))
            )}
          </div>
          <div className={classes.chat}>
            {selectedThreadId && detail ? (
              <>
                <Group
                  className={classes.chatHead}
                  justify="space-between"
                  wrap="nowrap"
                >
                  <Text fw={650}>{detail.username}</Text>
                  <Group gap="xs" wrap="nowrap">
                    {detail.archived_at ? null : (
                      <Button
                        variant="light"
                        size="compact-sm"
                        leftSection={<IconCheck size={14} />}
                        loading={archivingThread}
                        onClick={() => markDone("thread", selectedThreadId)}
                      >
                        {t("feedback.mark_done")}
                      </Button>
                    )}
                    <Button
                      variant="subtle"
                      color="red"
                      size="compact-sm"
                      leftSection={<IconTrash size={14} />}
                      onClick={() =>
                        setPendingDelete({kind: "thread", id: selectedThreadId})
                      }
                    >
                      {t("feedback.delete_chat")}
                    </Button>
                  </Group>
                </Group>
                {detail.archived_at ? (
                  <Text size="sm" c="dimmed" px={8} pb={8}>
                    {t("feedback.archived_chat")}
                  </Text>
                ) : null}
                <FeedbackThreadView
                  messages={detail.messages}
                  mineIsStaff
                  fill
                  sending={sending}
                  emptyHint={t("feedback.empty")}
                  onSend={async body => {
                    await reply({threadId: selectedThreadId, body}).unwrap()
                  }}
                  onDeleteMessage={messageId =>
                    setPendingDelete({kind: "message", id: messageId})
                  }
                />
              </>
            ) : (
              <Text c="dimmed" p="md">
                {t("feedback.inbox_pick")}
              </Text>
            )}
          </div>
        </div>
      )}
      <Modal
        opened={pendingDelete !== null}
        onClose={() => {
          if (!deleting) {
            setPendingDelete(null)
          }
        }}
        title={
          pendingDelete?.kind === "thread"
            ? t("feedback.delete_chat")
            : pendingDelete?.kind === "wish"
              ? t("feedback.delete_wish")
              : t("feedback.delete_message")
        }
      >
        <Text>
          {pendingDelete?.kind === "thread"
            ? t("feedback.delete_chat_confirm")
            : pendingDelete?.kind === "wish"
              ? t("feedback.delete_wish_confirm")
              : t("feedback.delete_message_confirm")}
        </Text>
        <Group justify="flex-end" mt="md">
          <Button
            variant="default"
            onClick={() => setPendingDelete(null)}
            disabled={deleting}
          >
            {t("common.cancel")}
          </Button>
          <Button
            color="red"
            loading={deleting}
            onClick={() => {
              if (!pendingDelete) {
                return
              }
              const target = pendingDelete
              const previousParams = new URLSearchParams(params)
              if (target.kind === "thread" && selectedThreadId === target.id) {
                const next = new URLSearchParams()
                setParams(withArchive(next), {replace: true})
              }
              if (target.kind === "wish" && selectedWishId === target.id) {
                const next = new URLSearchParams()
                next.set("tab", "wishes")
                setParams(withArchive(next), {replace: true})
              }
              const task =
                target.kind === "thread"
                  ? deleteThread(target.id).unwrap()
                  : target.kind === "wish"
                    ? deleteWish(target.id).unwrap()
                    : selectedThreadId
                      ? deleteMessage({
                          threadId: selectedThreadId,
                          messageId: target.id
                        }).unwrap()
                      : Promise.resolve()
              void task
                .then(() => {
                  setPendingDelete(null)
                })
                .catch(() => {
                  if (target.kind === "thread" || target.kind === "wish") {
                    setParams(previousParams, {replace: true})
                  }
                  notifications.show({
                    message: t("feedback.delete_error"),
                    color: "red"
                  })
                })
            }}
          >
            {t("common.delete")}
          </Button>
        </Group>
      </Modal>
    </div>
  )
}
