import {ERRORS_403_ACCESS_FORBIDDEN} from "@/cconstants"
import classes from "@/components/ViewportPage.module.css"
import {useGetPaginatedUsersQuery} from "@/features/users/apiSlice"
import {
  clearSelection,
  lastPageSizeUpdate,
  selectionAddMany,
  selectLastPageSize,
  selectSelectedIds
} from "@/features/users/usersSlice"
import {isHTTP403Forbidden} from "@/services/helpers"
import {Center, Checkbox, Group, Loader, Stack, Table} from "@mantine/core"
import {useState} from "react"
import {useDispatch, useSelector} from "react-redux"
import {useNavigate} from "react-router-dom"
import {useTranslation} from "react-i18next"

import Pagination from "@/components/Pagination"

import ActionButtons from "./ActionButtons"
import UserRow from "./UserRow"

export default function UsersList() {
  const selectedIds = useSelector(selectSelectedIds)
  const lastPageSize = useSelector(selectLastPageSize)
  const dispatch = useDispatch()
  const navigate = useNavigate()

  const [page, setPage] = useState<number>(1)
  const [pageSize, setPageSize] = useState<number>(lastPageSize)

  const {data, isLoading, isFetching, isError, error} =
    useGetPaginatedUsersQuery({
      page_number: page,
      page_size: pageSize
    })

  const onCheckAll = (checked: boolean) => {
    if (!data) {
      console.log(`undefined data`)
      return
    }

    if (checked) {
      // check all/select all group items
      dispatch(selectionAddMany(data.items.map(i => i.id)))
    } else {
      // uncheck all/unselect all group items
      dispatch(clearSelection())
    }
  }

  const onPageNumberChange = (page: number) => {
    setPage(page)
  }

  const onPageSizeChange = (value: string | null) => {
    if (value) {
      const pageSize = parseInt(value)

      dispatch(lastPageSizeUpdate(pageSize))
      // Reset to the first page: the current page number may no longer
      // exist with the new page size (e.g. page 3 of 10/page list becomes
      // out of range when the page size grows to 25), and the backend
      // would return an empty/invalid result for it.
      setPage(1)
      setPageSize(pageSize)
    }
  }

  if (isError && isHTTP403Forbidden(error)) {
    navigate(ERRORS_403_ACCESS_FORBIDDEN)
  }

  if (isLoading || !data) {
    return (
      <div className={classes.page}>
        <Stack className={classes.scroll}>
          <ActionButtons />
          <Center>
            <Loader type="bars" />
          </Center>
        </Stack>
      </div>
    )
  }

  if (data.items.length == 0) {
    return (
      <div className={classes.page}>
        <Stack className={classes.scroll}>
          <ActionButtons />
          <Empty />
        </Stack>
      </div>
    )
  }

  const userRows = data.items.map(u => <UserRow key={u.id} user={u} />)

  return (
    <div className={classes.page}>
      <Stack className={classes.scroll} style={{overflow: "auto"}} gap="sm">
        <Group>
          <ActionButtons /> {isFetching && <Loader size="sm" />}
        </Group>
        <Table stickyHeader>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>
                <Checkbox
                  checked={data.items.length == selectedIds.length}
                  onChange={e => onCheckAll(e.currentTarget.checked)}
                />
              </Table.Th>
              <Table.Th>Username</Table.Th>
              <Table.Th>Email</Table.Th>
              <Table.Th>ID</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>{userRows}</Table.Tbody>
        </Table>
        <Pagination
          pagination={{
            pageNumber: page,
            pageSize: pageSize,
            numPages: data.num_pages
          }}
          onPageNumberChange={onPageNumberChange}
          onPageSizeChange={onPageSizeChange}
          lastPageSize={lastPageSize}
        />
      </Stack>
    </div>
  )
}

function Empty() {
  const {t} = useTranslation()
  return (
    <Center>
      <Stack align="center">
        <div>{t("users.list_empty")}</div>
      </Stack>
    </Center>
  )
}
