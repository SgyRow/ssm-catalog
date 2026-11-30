import {useAppDispatch, useAppSelector} from "@/app/hooks"
import {useGetFolderQuery} from "@/features/nodes/apiSlice"
import PortalFolderTree from "@/features/portal/components/PortalFolderTree"
import {useGetPortalNodesQuery, useGetPortalRootQuery} from "@/features/portal/portalApiSlice"
import MspView from "@/features/msp/MspView"
import {
  HideEmptyFolders,
  INFORMATION_FOLDER
} from "@/features/msp/occupiedFolders"
import {STANDS_SECTION} from "@/features/msp/standSection"

const HIDDEN_FROM_CATALOG = [STANDS_SECTION]
import {useGetMspByNodeQuery} from "@/features/msp/mspApiSlice"
import {
  makePortalDocumentNavState,
  type PortalDocumentNavState
} from "@/features/portal/portalNavState"
import EditNodeVisibilityModal from "@/components/EditNodeVisibilityModal/EditNodeVisibilityModal"
import {useDisclosure} from "@mantine/hooks"
import {COMMANDER_VIEW, NODE_CREATE, NODE_UPDATE, PORTAL_SECTION_CREATE} from "@/scopes"
import StandMeasureSections from "@/features/portal/components/StandMeasureSections"
import {selectCurrentUser} from "@/slices/currentUser"
import type {BreadcrumbType, NodeType, UserDetails} from "@/types"
import {formatNodeDisplayTitle} from "@/utils"
import {
  homeFolderTreeToggled,
  selectHomeFolderTreeOpen
} from "@/features/ui/uiSlice"
import breadcrumbClasses from "@/components/Breadcrumbs/Breadcrumbs.module.css"
import classes from "@/features/portal/catalogPage.module.css"
import {
  Anchor,
  Box,
  Breadcrumbs,
  Button,
  Group,
  Loader,
  Paper,
  Stack,
  Switch,
  Text,
  ThemeIcon
} from "@mantine/core"
import {IconChevronRight, IconFile, IconFolder} from "@tabler/icons-react"
import {useMemo} from "react"
import {useSelector} from "react-redux"
import {Link, useParams} from "react-router-dom"
import {useTranslation} from "react-i18next"

function portalBreadcrumbTrail(
  crumb: BreadcrumbType | undefined,
  portalRootId: string | undefined
): BreadcrumbType {
  if (!crumb?.length) {
    return []
  }
  if (!portalRootId) {
    return crumb
  }
  const idx = crumb.findIndex(([id]) => id === portalRootId)
  if (idx >= 0) {
    return crumb.slice(idx)
  }
  return crumb
}

export default function PortalFolderPage() {
  const {t} = useTranslation()
  const dispatch = useAppDispatch()
  const {folderId} = useParams<{folderId: string}>()
  const user = useSelector(selectCurrentUser) as UserDetails | null
  const scopes = user?.scopes ?? []
  const portalFolderTreeOpen = useAppSelector(selectHomeFolderTreeOpen)
  const [visibilityOpened, {open: openVisibility, close: closeVisibility}] =
    useDisclosure(false)

  const {data: root} = useGetPortalRootQuery()
  const parentId = folderId || root?.id

  const {data: folderMeta} = useGetFolderQuery(parentId ?? "", {
    skip: !parentId
  })

  const documentNavState = useMemo(
    () => (root ? makePortalDocumentNavState(root) : null),
    [root]
  )

  const {data, isLoading, error} = useGetPortalNodesQuery(
    {parentId: parentId!, page_size: 500},
    {skip: !parentId}
  )

  // A folder node can anchor a measure (МСП). When it does, the folder is
  // rendered as the document (styled sections + PDF) plus any child nodes.
  // Use currentData and match node_id so leaving an MSP folder never keeps
  // showing the previous measure (RTK Query otherwise retains last `data`,
  // especially when the root lookup is skipped).
  const {currentData: mspData} = useGetMspByNodeQuery(parentId ?? "", {
    skip: !parentId
  })
  const msp =
    mspData && parentId && mspData.node_id === parentId ? mspData : undefined

  const catalogItems = useMemo(() => {
    const items = data?.items ?? []
    const withoutSection =
      parentId === root?.id
        ? items.filter(item => item.title !== STANDS_SECTION)
        : items
    if (folderMeta?.title === STANDS_SECTION) {
      return [...withoutSection].sort((a, b) =>
        a.title.localeCompare(b.title, "ru")
      )
    }
    return withoutSection
  }, [data?.items, parentId, root?.id, folderMeta?.title])

  const trail = useMemo(() => {
    const rootTitle = (id: string, title: string) =>
      root && id === root.id ? t("portal.root_folder") : title
    const computed = portalBreadcrumbTrail(folderMeta?.breadcrumb, root?.id)
    if (computed.length > 0) {
      return computed.map(
        ([id, title]) => [id, rootTitle(id, title)] as [string, string]
      ) as BreadcrumbType
    }
    if (root && parentId === root.id) {
      return [[root.id, t("portal.root_folder")]] as BreadcrumbType
    }
    return []
  }, [folderMeta?.breadcrumb, root, parentId, t])

  if (!parentId) {
    return <Loader />
  }

  if (isLoading) {
    return <Loader />
  }

  if (error || !data) {
    return (
      <Text p="md" c="red">
        {t("portal.load_error")}
      </Text>
    )
  }

  const showCommanderLink = scopes.includes(COMMANDER_VIEW)
  const canEditVisibility = scopes.includes(NODE_UPDATE)

  const standsCrumb = trail.find(([, title]) => title === STANDS_SECTION)
  const standsIdx = trail.findIndex(([, title]) => title === STANDS_SECTION)
  const inStandMeasure = standsIdx >= 0 && standsIdx === trail.length - 2
  const inStands = Boolean(standsCrumb)
  const treeRootId = standsCrumb?.[0] ?? root?.id
  const treeTitle = inStands ? STANDS_SECTION : t("portal.root_folder")

  const showTree = root && treeRootId && documentNavState && portalFolderTreeOpen

  return (
    <Group
      align="stretch"
      wrap="nowrap"
      gap="md"
      p="md"
      className={classes.page}
    >
      {showTree && treeRootId && documentNavState ? (
        <PortalFolderTree
          portalRootId={treeRootId}
          portalRootTitle={treeTitle}
          hiddenRootChildTitles={inStands ? undefined : HIDDEN_FROM_CATALOG}
          currentFolderId={parentId}
          height="100%"
          documentNavState={documentNavState}
        />
      ) : null}
      <Stack gap="md" className={classes.column}>
        <Group
          justify="space-between"
          align="center"
          wrap="wrap"
          gap="sm"
          className={classes.header}
        >
          <Box style={{flex: 1, minWidth: 0}}>
            {trail.length > 0 ? (
              <Breadcrumbs
                separator="›"
                className={breadcrumbClasses.breadcrumbs}
              >
                {trail.map(([id, title], index) => {
                  const isLast = index === trail.length - 1
                  return isLast ? (
                    <Anchor key={id} title={title} fw={600}>
                      {title}
                    </Anchor>
                  ) : (
                    <Anchor
                      key={id}
                      component={Link}
                      to={`/portal/folder/${id}`}
                      title={title}
                    >
                      {title}
                    </Anchor>
                  )
                })}
              </Breadcrumbs>
            ) : null}
          </Box>
          <Group wrap="nowrap" gap="sm">
            {root && documentNavState ? (
              <Switch
                size="xs"
                label={t("homeFolderTree.show")}
                checked={portalFolderTreeOpen}
                onChange={() => dispatch(homeFolderTreeToggled())}
              />
            ) : null}
            {canEditVisibility ? (
              <Button variant="default" onClick={openVisibility}>
                {t("node.visibility.button")}
              </Button>
            ) : null}
            {showCommanderLink ? (
              <Button component={Link} to={`/folder/${parentId}`}>
                {t("portal.manage_in_commander")}
              </Button>
            ) : null}
          </Group>
        </Group>

        {msp ? (
          <Paper
            shadow="xs"
            p="md"
            radius="md"
            withBorder
            className={classes.mspPanel}
          >
            <MspView
              msp={msp}
              canEdit={scopes.includes(NODE_UPDATE)}
              childrenNodes={catalogItems}
              childNav={row => ({
                to:
                  row.ctype === "folder"
                    ? `/portal/folder/${row.id}`
                    : `/document/${row.id}`,
                state:
                  row.ctype === "folder"
                    ? undefined
                    : documentNavState ?? undefined
              })}
            />
          </Paper>
        ) : inStandMeasure ? (
          <StandMeasureSections
            items={catalogItems}
            parentId={parentId}
            canCreate={
              scopes.includes(PORTAL_SECTION_CREATE) &&
              scopes.includes(NODE_CREATE)
            }
            documentNavState={documentNavState}
          />
        ) : (
          <HideEmptyFolders
            items={catalogItems}
            enabled={folderMeta?.title === INFORMATION_FOLDER}
          >
            {({pending, visible}) =>
              pending ? (
                <Loader />
              ) : visible.length === 0 ? (
                <Paper withBorder p="xl" radius="md">
                  <Text c="dimmed" ta="center">
                    {t("portal.folder_empty")}
                  </Text>
                </Paper>
              ) : (
                <CatalogNodeList
                  items={visible}
                  documentNavState={documentNavState}
                />
              )
            }
          </HideEmptyFolders>
        )}
      </Stack>
      {canEditVisibility ? (
        <EditNodeVisibilityModal
          opened={visibilityOpened}
          onClose={closeVisibility}
          nodeID={parentId}
        />
      ) : null}
    </Group>
  )
}

function CatalogNodeList({
  items,
  documentNavState
}: {
  items: NodeType[]
  documentNavState: PortalDocumentNavState | null
}) {
  return (
    <Stack gap="sm" className={classes.list}>
      {items.map(row => {
        const isFolder = row.ctype === "folder"
        return (
          <Paper
            key={row.id}
            withBorder
            p="sm"
            radius="md"
            shadow="xs"
            className={classes.item}
            styles={{
              root: {
                transition: "background-color 120ms ease",
                "&:hover": {
                  backgroundColor: "var(--mantine-color-default-hover)"
                }
              }
            }}
          >
            <Anchor
              component={Link}
              to={isFolder ? `/portal/folder/${row.id}` : `/document/${row.id}`}
              state={isFolder ? undefined : documentNavState ?? undefined}
              underline="never"
              c="var(--mantine-color-text)"
              display="block"
            >
              <Group wrap="nowrap" gap="md" justify="space-between" align="flex-start">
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
                  <Text fw={500} size="md" className={classes.itemTitle}>
                    {formatNodeDisplayTitle(row.title, row.ctype)}
                  </Text>
                </Group>
                {isFolder ? (
                  <IconChevronRight
                    size={18}
                    stroke={1.5}
                    color="var(--mantine-color-dimmed)"
                    style={{flexShrink: 0, marginTop: 4}}
                    aria-hidden
                  />
                ) : null}
              </Group>
            </Anchor>
          </Paper>
        )
      })}
    </Stack>
  )
}
