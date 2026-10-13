import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { useNoahPatients } from '@/hooks/useNoahClinicalReview'
import { formatDate, formatDateTime } from '@/lib/format'
import type { CdrPatientListItem, CdrPatientListSortKey, ListSortOrder } from '@quiver/types'
import { CDR_LIST_MIN_SEARCH_LENGTH, CDR_PATIENT_LIST_SORT_KEYS } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

type NoahPatientListProps = {
  basePath?: string
}

function displayName(row: {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
}): string {
  if (row.displayFullName) return row.displayFullName
  const parts = [row.givenName, row.familyName].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : '—'
}

function isPatientSort(value: string): value is CdrPatientListSortKey {
  return (CDR_PATIENT_LIST_SORT_KEYS as readonly string[]).includes(value)
}

export function NoahPatientList({ basePath = '/clinical-review' }: NoahPatientListProps) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [includeDeactivated, setIncludeDeactivated] = useState(false)
  const { paging, setPaging } = useCdrListPaging({ sort: 'familyName', order: 'ASC' })

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useResetCdrPageWhenFiltersChange(setPaging, { debouncedSearch, includeDeactivated })

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const sort = isPatientSort(paging.sort) ? paging.sort : 'familyName'
  const listQuery = useNoahPatients({
    q,
    includeDeactivated,
    page: paging.page,
    limit: paging.pageSize,
    sort,
    order: paging.order,
  })
  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / paging.pageSize))
  useClampCdrPageToTotal(paging, setPaging, listQuery.data?.total)
  const filtersActive = (q != null && q.length > 0) || includeDeactivated

  const columns = useMemo((): ColumnDef<CdrPatientListItem>[] => {
    return [
      {
        id: 'familyName',
        accessorFn: (row) => displayName(row),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        cell: ({ row }) => (
          <Link
            className="text-primary font-medium hover:underline"
            to={`${basePath}/noah/${encodeURIComponent(row.original.slug)}`}
          >
            {displayName(row.original)}
          </Link>
        ),
        meta: { label: 'Name' },
      },
      {
        id: 'dateOfBirth',
        accessorKey: 'dateOfBirth',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="DOB" />,
        cell: ({ row }) => formatDate(row.original.dateOfBirth),
        meta: { label: 'DOB' },
      },
      {
        id: 'ehrUpdatedAt',
        accessorKey: 'ehrUpdatedAt',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Updated" />,
        cell: ({ row }) => (
          <span className="text-muted-foreground text-xs">
            {formatDateTime(row.original.ehrUpdatedAt)}
          </span>
        ),
        meta: { label: 'Updated' },
      },
      {
        id: 'status',
        accessorFn: (row) => (row.deactivatedAt != null ? 'Deactivated' : 'Active'),
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) =>
          row.original.deactivatedAt != null ? (
            <Badge variant="secondary">Deactivated</Badge>
          ) : (
            <Badge variant="outline">Active</Badge>
          ),
        meta: { label: 'Status' },
      },
    ]
  }, [basePath])

  const pagination: PaginationState = { pageIndex: paging.page - 1, pageSize: paging.pageSize }
  const sorting: SortingState = [{ id: sort, desc: paging.order === 'DESC' }]

  if (listQuery.isError) {
    return (
      <QueryError
        message="Failed to load Noah patients."
        onRetry={() => void listQuery.refetch()}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Noah</h1>
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.slug}
        accessibleName="Noah patients"
        searchPlaceholder="Name…"
        globalFilter={search}
        onGlobalFilterChange={setSearch}
        manualFiltering
        manualPagination
        manualSorting
        pageCount={pageCount}
        rowCount={total}
        pagination={pagination}
        onPaginationChange={(updater) => {
          const next = typeof updater === 'function' ? updater(pagination) : updater
          setPaging({ page: next.pageIndex + 1, pageSize: next.pageSize })
        }}
        sorting={sorting}
        onSortingChange={(updater) => {
          const next = typeof updater === 'function' ? updater(sorting) : updater
          const first = next[0]
          if (first == null || !isPatientSort(first.id)) {
            setPaging({ page: 1, sort: 'familyName', order: 'ASC' })
            return
          }
          setPaging({
            page: 1,
            sort: first.id,
            order: (first.desc ? 'DESC' : 'ASC') as ListSortOrder,
          })
        }}
        pageSizeOptions={[...CDR_TABLE_PAGE_SIZE_OPTIONS]}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching && !listQuery.isLoading}
        toolbar={
          <div className="flex items-center gap-2">
            <Switch
              id="noah-include-deactivated"
              checked={includeDeactivated}
              onCheckedChange={setIncludeDeactivated}
            />
            <Label htmlFor="noah-include-deactivated">Show deactivated</Label>
          </div>
        }
        emptyState={
          <EmptyState
            icon={Users}
            noFilterMatches={filtersActive}
            title={filtersActive ? 'No Noah patients match' : 'No Noah patients yet'}
            description={
              filtersActive
                ? 'Try changing search or filters.'
                : 'Noah patients appear after Harvest or a delivered change. Refresh grant does not add a patient.'
            }
          />
        }
      />
    </div>
  )
}
