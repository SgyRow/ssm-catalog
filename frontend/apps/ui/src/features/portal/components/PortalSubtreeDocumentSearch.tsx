import {useAdvancedSearchQuery} from "@/features/search/advancedApiSlice"
import {formatNodeDisplayTitle} from "@/utils"
import {
  Group,
  Loader,
  Paper,
  ScrollArea,
  Stack,
  Table,
  Text,
  TextInput
} from "@mantine/core"
import {useDebouncedValue} from "@mantine/hooks"
import {IconFile, IconSearch} from "@tabler/icons-react"
import {useEffect, useState, type ReactNode} from "react"
import {useTranslation} from "react-i18next"

export type PickerSearchHit = {id: string; title: string}

type Props = {
  /** Portal folder whose descendants are searched. */
  underId: string
  active: boolean
  renderAction: (item: PickerSearchHit) => ReactNode
}

/** Title search inside a portal folder. The folder browser stays in the parent. */
export default function PortalSubtreeDocumentSearch({
  underId,
  active,
  renderAction
}: Props) {
  const {t} = useTranslation()
  const [query, setQuery] = useState("")
  const [debounced] = useDebouncedValue(query, 300)
  const term = debounced.trim()
  const searching = term.length >= 2

  useEffect(() => {
    if (!active) {
      setQuery("")
    }
  }, [active])

  const {data, isFetching, isError} = useAdvancedSearchQuery(
    {
      title: term,
      entity_type: "document",
      under_id: underId,
      page_number: 1,
      page_size: 50
    },
    {skip: !active || !searching || !underId}
  )

  const items = data?.items ?? []

  return (
    <Stack gap="xs">
      <TextInput
        value={query}
        onChange={event => setQuery(event.currentTarget.value)}
        placeholder={t("portal.picker_search_placeholder")}
        aria-label={t("portal.picker_search_placeholder")}
        leftSection={<IconSearch size={16} />}
        rightSection={searching && isFetching ? <Loader size="xs" /> : null}
      />
      {searching ? (
        <Paper withBorder>
          <Stack gap={0}>
            <Text size="xs" c="dimmed" px="sm" pt="xs">
              {t("portal.picker_search_results")}
            </Text>
            {isError ? (
              <Text size="sm" c="red" p="sm">
                {t("portal.picker_search_empty")}
              </Text>
            ) : !isFetching && items.length === 0 ? (
              <Text size="sm" c="dimmed" p="sm">
                {t("portal.picker_search_empty")}
              </Text>
            ) : (
              <ScrollArea h={180}>
                <Table highlightOnHover>
                  <Table.Tbody>
                    {items.map(item => (
                      <Table.Tr key={item.id}>
                        <Table.Td>
                          <Group gap="xs" wrap="nowrap">
                            <IconFile size={18} />
                            <Text size="sm">
                              {formatNodeDisplayTitle(item.title, "document")}
                            </Text>
                          </Group>
                        </Table.Td>
                        <Table.Td w={140}>
                          {renderAction({id: item.id, title: item.title})}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </ScrollArea>
            )}
          </Stack>
        </Paper>
      ) : null}
    </Stack>
  )
}
