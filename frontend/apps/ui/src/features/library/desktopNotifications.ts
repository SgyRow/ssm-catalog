const STORAGE_KEY = "pmg.desktopNotifications"

export const DESKTOP_NOTIFICATION_EVENT = "pmg-desktop-notification"

export type DesktopNotificationDetail = {
  id: string
  href?: string
}

export type DesktopNotificationPermission =
  | NotificationPermission
  | "unsupported"

export function desktopNotificationsSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof Notification !== "undefined"
  )
}

export function readDesktopNotificationPermission(): DesktopNotificationPermission {
  if (!desktopNotificationsSupported()) {
    return "unsupported"
  }
  return Notification.permission
}

export function desktopNotificationsEnabled(): boolean {
  if (readDesktopNotificationPermission() !== "granted") {
    return false
  }
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1"
  } catch {
    return false
  }
}

export function setDesktopNotificationsPreference(enabled: boolean): void {
  try {
    if (enabled) {
      window.localStorage.setItem(STORAGE_KEY, "1")
    } else {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    /* private mode or blocked storage */
  }
}

export async function requestDesktopNotificationPermission(): Promise<DesktopNotificationPermission> {
  if (!desktopNotificationsSupported()) {
    return "unsupported"
  }
  const result = await Notification.requestPermission()
  if (result === "granted") {
    setDesktopNotificationsPreference(true)
  }
  return result
}

export function appWindowIsActive(): boolean {
  return document.visibilityState === "visible" && document.hasFocus()
}

export function showDesktopNotification(notice: {
  id: string
  title: string
  body: string
  href?: string
}): void {
  if (!desktopNotificationsEnabled() || appWindowIsActive()) {
    return
  }
  const body = notice.body.trim()
  let created: Notification
  try {
    created = new Notification(notice.title, {
      body,
      tag: notice.id,
      lang: document.documentElement.lang || "ru"
    })
  } catch {
    return
  }
  created.onclick = () => {
    window.focus()
    created.close()
    const detail: DesktopNotificationDetail = {
      id: notice.id,
      href: notice.href
    }
    window.dispatchEvent(new CustomEvent(DESKTOP_NOTIFICATION_EVENT, {detail}))
  }
}
