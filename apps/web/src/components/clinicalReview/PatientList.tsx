import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  CDR_TABLE_PAGE_SIZE_OPTIONS,
  useCdrListPaging,
  useClampCdrPageToTotal,
  useResetCdrPageWhenFiltersChange,
} from '@/hooks/useCdrListPaging'
import { useCdrPatients } from '@/hooks/useCdrPatients'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { canAccessFeature } from '@/lib/featureAccess'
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
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { Target, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'

type PatientListProps = {
  basePath?: string
  contextLabel?: string
  bullseyeBasePath?: string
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

export function PatientList({
  basePath = '/clinical-review',
  contextLabel,
  bullseyeBasePath = '/bullseye',
}: PatientListProps) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [includeDeactivated, setIncludeDeactivated] = useState(false)
  const [hasInsurancePolicy, setHasInsurancePolicy] = useState(false)
  const [hasRemsMeasures, setHasRemsMeasures] = useState(false)
  const { paging, setPaging } = useCdrListPaging({ sort: 'familyName', order: 'ASC' })

  const featureAccess = useFeatureAccessQuery()
  const canOpenBullseye = canAccessFeature(featureAccess.data, 'bullseye.viewer')
  const showBullseyeActions = hasRemsMeasures && canOpenBullseye && !featureAccess.isLoading

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useResetCdrPageWhenFiltersChange(setPaging, {
    debouncedSearch,
    includeDeactivated,
    hasInsurancePolicy,
    hasRemsMeasures,
  })

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const sort = isPatientSort(paging.sort) ? paging.sort : 'familyName'

  const listQuery = useCdrPatients({
    q,
    includeDeactivated,
    ...(hasInsurancePolicy ? { hasInsurancePolicy: true } : {}),
    ...(hasRemsMeasures ? { hasRemsMeasures: true } : {}),
    page: paging.page,
    limit: paging.pageSize,
    sort,
    order: paging.order,
  })

  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / paging.pageSize))
  useClampCdrPageToTotal(paging, setPaging, listQuery.data?.total)

  const filtersActive =
    (q != null && q.length > 0) || hasInsurancePolicy || hasRemsMeasures || includeDeactivated

  const columns = useMemo((): ColumnDef<CdrPatientListItem>[] => {
    const cols: ColumnDef<CdrPatientListItem>[] = [
      {
        id: 'familyName',
        accessorFn: (row) => displayName(row),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        cell: ({ row }) => (
          <Link
            className="text-primary font-medium hover:underline"
            to={`${basePath}/${encodeURIComponent(row.original.slug)}`}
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
        id: 'ehrId',
        accessorKey: 'ehrId',
        header: ({ column }) => <DataTableColumnHeader column={column} title="EHR id" />,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.ehrId ?? '—'}</span>,
        meta: { label: 'EHR id' },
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
    if (showBullseyeActions) {
      cols.push({
        id: 'actions',
        enableSorting: false,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Actions" />,
        cell: ({ row }) => (
          <Button variant="outline" size="sm" asChild>
            <Link to={`${bullseyeBasePath}?patient=${encodeURIComponent(row.original.slug)}`}>
              <Target className="mr-2 size-4" />
              Bullseye
            </Link>
          </Button>
        ),
        meta: { label: 'Actions' },
      })
    }
    return cols
  }, [basePath, bullseyeBasePath, showBullseyeActions])

  const pagination: PaginationState = { pageIndex: paging.page - 1, pageSize: paging.pageSize }
  const sorting: SortingState = [{ id: sort, desc: paging.order === 'DESC' }]

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load patients." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Clinical Data Review</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Patients"
        searchPlaceholder="Name or EHR id…"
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
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <Switch
                id="has-insurance-policy"
                checked={hasInsurancePolicy}
                onCheckedChange={setHasInsurancePolicy}
              />
              <Label htmlFor="has-insurance-policy">Has insurance policy</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="has-rems-measures"
                checked={hasRemsMeasures}
                onCheckedChange={setHasRemsMeasures}
              />
              <Label htmlFor="has-rems-measures">Has REM data</Label>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="include-deactivated"
                checked={includeDeactivated}
                onCheckedChange={setIncludeDeactivated}
              />
              <Label htmlFor="include-deactivated">Show deactivated</Label>
            </div>
          </div>
        }
        emptyState={
          <EmptyState
            icon={Users}
            noFilterMatches={filtersActive}
            title={filtersActive ? 'No patients match' : 'No patients yet'}
            description={
              hasRemsMeasures
                ? 'No patients with REM data match your filters.'
                : hasInsurancePolicy
                  ? 'No patients with an active insurance policy match your filters.'
                  : filtersActive
                    ? 'Try changing search or filters.'
                    : 'Run an EHR sync from the org admin panel first.'
            }
          />
        }
      />
    </div>
  )
}
