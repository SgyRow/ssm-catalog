import {Anchor, Stack, Text} from "@mantine/core"
import {skipToken} from "@reduxjs/toolkit/query"
import {useTranslation} from "react-i18next"
import {Link} from "react-router-dom"

import {useAppSelector} from "@/app/hooks"
import {useListDocumentNewsQuery} from "@/features/portal/portalApiSlice"
import {PORTAL_FEED_VIEW} from "@/scopes"
import {selectCurrentUser} from "@/slices/currentUser"

/**
 * News posts that attach this document. Shown next to the measure links
 * in the "About the file" panel.
 */
export default function DocumentNewsLinks({documentId}: {documentId?: string}) {
  const {t} = useTranslation()
  const user = useAppSelector(selectCurrentUser)
  const canViewFeed = (user?.scopes ?? []).includes(PORTAL_FEED_VIEW)
  const {data} = useListDocumentNewsQuery(
    documentId && canViewFeed ? documentId : skipToken
  )

  if (!documentId || !data?.length) {
    return null
  }

  return (
    <Stack gap={4} mt="md">
      <Text size="sm" fw={600}>
        {t("portal.news_used_in")}
      </Text>
      {data.map(item => (
        <Anchor
          key={item.id}
          component={Link}
          to={`/portal/feed?news=${item.id}&section=${
            item.is_archived ? "archive" : "active"
          }`}
          size="sm"
        >
          {item.is_archived
            ? `${item.title} (${t("portal.news_archived_badge")})`
            : item.title}
        </Anchor>
      ))}
    </Stack>
  )
}
