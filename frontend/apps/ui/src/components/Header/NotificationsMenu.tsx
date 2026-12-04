import {useAppDispatch, useAppSelector} from "@/app/hooks"
import {apiSlice} from "@/features/api/slice"
import {
  useGetLibraryNotificationsQuery,
  useMarkLibraryNotificationReadMutation
} from "@/features/library/libraryApiSlice"
import {watchedChangeHref} from "@/features/library/libraryItem"
import {USER_ME} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"
import type {User} from "@/types"
import {formatApiDateTime} from "@/utils/formatDateTime"
import {
  DESKTOP_NOTIFICATION_EVENT,
  desktopNotificationsEnabled,
  readDesktopNotificationPermission,
  requestDesktopNotificationPermission,
  setDesktopNotificationsPreference,
  showDesktopNotification,
  type DesktopNotificationDetail,
  type DesktopNotificationPermission
} from "@/features/library/desktopNotifications"
import {
  Button,
  Divider,
  Group,
  Indicator,
  Loader,
  Paper,
  Popover,
  Stack,
  Switch,
  Text,
  Tooltip,
  UnstyledButton
} from "@mantine/core"
import {notifications} from "@mantine/notifications"
import {IconBell} from "@tabler/icons-react"
import * as React from "react"
import {useTranslation} from "react-i18next"
import {useNavigate} from "react-router-dom"
import {getWSURL} from "@/utils"
import {subscribeNotificationsMenu} from "@/components/Header/notificationsMenuControl"

type NotificationPayload = {
  document_id?: string
  document_version_id?: string
  node_id?: string
  msp_id?: string
  type_section_id?: string
  in_portal?: boolean
  title?: string
  finished_at?: string
  news_id?: string
  author_username?: string
  username?: string
  preview?: string
  from_staff?: boolean
  thread_id?: string
  wish_id?: string
  subject?: string
}

const NotificationsMenu: React.FC = () => {
  const {t} = useTranslation()
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const user = useAppSelector(selectCurrentUser) as User | null
  const scopes = user?.scopes ?? []

  const hasScope = scopes.includes(USER_ME)
  const {data, isLoading, refetch} = useGetLibraryNotificationsQuery(50, {
    skip: !hasScope,
    pollingInterval: 60_000
  })
  const [markRead] = useMarkLibraryNotificationReadMutation()
  const [markingId, setMarkingId] = React.useState<string | null>(null)
  const [opened, setOpened] = React.useState(false)
  const [desktopOn, setDesktopOn] = React.useState(desktopNotificationsEnabled)
  const [desktopPermission, setDesktopPermission] =
    React.useState<DesktopNotificationPermission>(
      readDesktopNotificationPermission
    )
  const seenNotificationIds = React.useRef<Set<string> | null>(null)
  const refetchRef = React.useRef(refetch)
  refetchRef.current = refetch

  React.useEffect(() => subscribeNotificationsMenu(setOpened), [])

  const unreadCount =
    data?.filter(n => !n.read_at && n.kind !== "ocr_completed").length ?? 0
  const rows = (data ?? []).filter(n => n.kind !== "ocr_completed")

  React.useEffect(() => {
    if (!hasScope) {
      return
    }
    const wsUrl = getWSURL()
    if (!wsUrl) {
      return
    }

    let stopped = false
    let socket: WebSocket | null = null
    let retryTimer = 0

    const connect = () => {
      if (stopped) {
        return
      }
      const ws = new WebSocket(wsUrl)
      socket = ws
      ws.addEventListener("message", (event: MessageEvent<string>) => {
        let kind = ""
        try {
          kind = String((JSON.parse(event.data) as {type?: string}).type ?? "")
        } catch {
          return
        }
        // The server greets every socket with "connected". Refetch only when
        // a notification actually changes.
        if (kind !== "notifications_updated") {
          return
        }
        void refetchRef.current()
        dispatch(apiSlice.util.invalidateTags(["Feedback"]))
      })
      ws.addEventListener("close", () => {
        if (stopped || socket !== ws) {
          return
        }
        retryTimer = window.setTimeout(connect, 15_000)
      })
    }

    connect()
    return () => {
      stopped = true
      window.clearTimeout(retryTimer)
      socket?.close()
    }
  }, [dispatch, hasScope])

  const parsePayload = (payload: string | null): NotificationPayload | null => {
    if (!payload) {
      return null
    }
    try {
      return JSON.parse(payload) as NotificationPayload
    } catch {
      return null
    }
  }

  const formatNotification = React.useCallback(
    (kind: string, payload: string | null) => {
      const parsed = parsePayload(payload)
      if (kind === "ocr_completed") {
        return {
          title: kind,
          message: payload || "",
          documentId: parsed?.document_id
        }
      }

      if (kind === "feedback_wish") {
        const preview = parsed?.preview?.trim() ?? ""
        const username = parsed?.username?.trim() ?? ""
        const subject = parsed?.title?.trim() ?? parsed?.subject?.trim() ?? ""
        const wishId = parsed?.wish_id?.trim() ?? ""
        return {
          title: t("library.notification.feedback_wish.title"),
          message: t("library.notification.feedback_wish.incoming", {
            username,
            subject: subject || preview
          }),
          feedbackPath: wishId
            ? `/feedback?wish=${wishId}`
            : "/feedback?tab=wishes"
        }
      }

      if (kind === "feedback_message") {
        const preview = parsed?.preview?.trim() ?? ""
        const username = parsed?.username?.trim() ?? ""
        const fromStaff = Boolean(parsed?.from_staff)
        const threadId = parsed?.thread_id?.trim() ?? ""
        return {
          title: t("library.notification.feedback_message.title"),
          message: fromStaff
            ? t("library.notification.feedback_message.reply", {preview})
            : t("library.notification.feedback_message.incoming", {
                username,
                preview
              }),
          feedbackPath: fromStaff
            ? `${window.location.pathname}?feedback=1`
            : threadId
              ? `/feedback?thread=${threadId}`
              : "/feedback"
        }
      }

      if (kind === "watched_document_changed") {
        const title = parsed?.title?.trim() ?? ""
        const href = watchedChangeHref({
          document_id: parsed?.document_id?.trim(),
          node_id: parsed?.node_id?.trim(),
          type_section_id: parsed?.type_section_id?.trim(),
          in_portal: parsed?.in_portal,
          msp_id: parsed?.msp_id?.trim()
        })
        return {
          title: t("library.notification.watched_document_changed.title"),
          message: title
            ? t("library.notification.watched_document_changed.message", {
                title
              })
            : t(
                "library.notification.watched_document_changed.message_no_title"
              ),
          documentId: parsed?.document_id?.trim() || undefined,
          itemHref: href
        }
      }

      if (kind === "portal_feed_published") {
        const newsTitle = parsed?.title?.trim() ?? ""
        const author = parsed?.author_username?.trim() ?? ""
        return {
          title: t("library.notification.portal_feed_published.title"),
          message: newsTitle
            ? t("library.notification.portal_feed_published.message", {
                title: newsTitle,
                author
              })
            : t("library.notification.portal_feed_published.message_no_title", {
                author
              }),
          feedPath: "/portal/feed"
        }
      }

      return {
        title: kind,
        message: payload || ""
      }
    },
    [t]
  )

  React.useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<DesktopNotificationDetail>).detail
      if (!detail?.id) {
        return
      }
      void markRead(detail.id)
      if (detail.href) {
        navigate(detail.href)
      }
    }
    window.addEventListener(DESKTOP_NOTIFICATION_EVENT, onOpen)
    return () => window.removeEventListener(DESKTOP_NOTIFICATION_EVENT, onOpen)
  }, [markRead, navigate])

  React.useEffect(() => {
    if (!opened) {
      return
    }
    setDesktopPermission(readDesktopNotificationPermission())
    setDesktopOn(desktopNotificationsEnabled())
  }, [opened])

  React.useEffect(() => {
    if (!data) {
      return
    }
    const incoming = data.filter(n => n.kind !== "ocr_completed")
    if (seenNotificationIds.current === null) {
      seenNotificationIds.current = new Set(incoming.map(n => n.id))
      return
    }
    const seen = seenNotificationIds.current
    const fresh = incoming.filter(n => !n.read_at && !seen.has(n.id))
    for (const row of incoming) {
      seen.add(row.id)
    }
    for (const row of fresh.slice(0, 5)) {
      const item = formatNotification(row.kind, row.payload)
      showDesktopNotification({
        id: row.id,
        title: item.title,
        body: item.message,
        href:
          item.itemHref ||
          (item.documentId ? `/document/${item.documentId}` : undefined) ||
          item.feedPath ||
          item.feedbackPath ||
          undefined
      })
    }
  }, [data, formatNotification])

  const onDesktopToggle = (enabled: boolean) => {
    if (!enabled) {
      setDesktopNotificationsPreference(false)
      setDesktopOn(false)
      return
    }
    void requestDesktopNotificationPermission().then(result => {
      setDesktopPermission(result)
      setDesktopOn(result === "granted")
    })
  }

  const desktopHint =
    desktopPermission === "denied"
      ? t("library.desktop_notifications_denied")
      : desktopPermission === "unsupported"
        ? null
        : t("library.desktop_notifications_hint")

  return hasScope ? (
    <Popover
      opened={opened}
      onChange={setOpened}
      withArrow
      position="bottom-end"
      width={380}
    >
      <Popover.Target>
        <Tooltip label={t("library.tab_notifications")}>
          <Indicator
            label={unreadCount > 0 ? unreadCount : undefined}
            disabled={unreadCount === 0}
            size={16}
          >
            <UnstyledButton
              aria-label={t("library.tab_notifications")}
              onClick={() => setOpened(current => !current)}
            >
              <IconBell />
            </UnstyledButton>
          </Indicator>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown p="sm">
        <Text fw={600} mb="sm">
          {t("library.tab_notifications")}
        </Text>
        <Group justify="space-between" wrap="nowrap" align="flex-start" mb="xs">
          <Stack gap={2}>
            <Text size="sm">{t("library.desktop_notifications")}</Text>
            {desktopHint ? (
              <Text size="xs" c="dimmed">
                {desktopHint}
              </Text>
            ) : null}
          </Stack>
          <Switch
            checked={desktopOn}
            disabled={
              desktopPermission === "denied" ||
              desktopPermission === "unsupported"
            }
            aria-label={t("library.desktop_notifications")}
            onChange={event => onDesktopToggle(event.currentTarget.checked)}
          />
        </Group>
        <Divider mb="sm" />
        <Stack gap="sm" style={{maxHeight: 400, overflowY: "auto"}}>
          {isLoading ? (
            <Loader size="sm" />
          ) : (
            <>
              {rows.map(n => {
                const item = formatNotification(n.kind, n.payload)
                return (
                  <Paper key={n.id} withBorder p="sm">
                    <Group justify="space-between">
                      <Stack gap={4}>
                        <Text size="sm" fw={600}>
                          {item.title}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {formatApiDateTime(n.created_at)}
                        </Text>
                        {item.message ? (
                          <Text size="sm">{item.message}</Text>
                        ) : null}
                        {item.itemHref || item.documentId ? (
                          <Button
                            size="xs"
                            variant="subtle"
                            p={0}
                            justify="flex-start"
                            onClick={() =>
                              navigate(
                                item.itemHref || `/document/${item.documentId}`
                              )
                            }
                          >
                            {t("library.notification.open_item")}
                          </Button>
                        ) : null}
                        {item.feedPath ? (
                          <Button
                            size="xs"
                            variant="subtle"
                            p={0}
                            justify="flex-start"
                            onClick={async () => {
                              if (!n.read_at) {
                                await markRead(n.id)
                              }
                              navigate(item.feedPath!)
                            }}
                          >
                            {t("library.notification.open_feed")}
                          </Button>
                        ) : null}
                        {item.feedbackPath ? (
                          <Button
                            size="xs"
                            variant="subtle"
                            p={0}
                            justify="flex-start"
                            onClick={async () => {
                              if (!n.read_at) {
                                await markRead(n.id)
                              }
                              navigate(item.feedbackPath!)
                            }}
                          >
                            {t("library.notification.open_feedback")}
                          </Button>
                        ) : null}
                      </Stack>
                      {!n.read_at ? (
                        <Button
                          size="xs"
                          variant="light"
                          loading={markingId === n.id}
                          disabled={markingId !== null && markingId !== n.id}
                          onClick={async () => {
                            setMarkingId(n.id)
                            try {
                              await markRead(n.id).unwrap()
                            } catch {
                              notifications.show({
                                title: t("library.error"),
                                message: t("library.load_error"),
                                color: "red"
                              })
                            } finally {
                              setMarkingId(null)
                            }
                          }}
                        >
                          {t("library.mark_read")}
                        </Button>
                      ) : (
                        <Text size="xs" c="dimmed">
                          {t("library.read")}
                        </Text>
                      )}
                    </Group>
                  </Paper>
                )
              })}
              {rows.length === 0 ? (
                <Text c="dimmed">{t("library.empty_notifications")}</Text>
              ) : null}
            </>
          )}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  ) : null
}

export default NotificationsMenu
