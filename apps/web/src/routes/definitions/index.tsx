import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { useDefinitions } from '@/hooks/useDefinitions'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type ColumnFiltersState,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import type { DefinitionKind, DefinitionListItem, DefinitionSurface } from '@quiver/types'
import { BookOpen } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

const PAGE_SIZES = [25, 50, 100] as const
const DEFAULT_PAGE_SIZE = 100

const KIND_LABEL: Record<DefinitionKind, string> = {
  kpi: 'KPI',
  datapoint: 'Datapoint',
  rule: 'Rule',
}

const SURFACE_LABEL: Record<DefinitionSurface, string> = {
  vcp: 'VCP',
  financial: 'Financial',
}

const REVIEW_LABEL = {
  'as-built': 'As built',
  'provisional-pending-sme': 'Provisional',
  'sme-approved': 'SME approved',
} as const

function facetValue(filters: ColumnFiltersState, id: string): string {
  const value = filters.find((filter) => filter.id === id)?.value
  return typeof value === 'string' && value.length > 0 ? value : 'all'
}

function withFacet(filters: ColumnFiltersState, id: string, value: string): ColumnFiltersState {
  const rest = filters.filter((filter) => filter.id !== id)
  if (value === 'all') return rest
  return [...rest, { id, value }]
}

/** Page size that keeps a hash target mounted. Stays on a listed option when one fits. */
function pageSizeForTarget(itemCount: number, current: number): number {
  if (current >= itemCount) return current
  return PAGE_SIZES.find((size) => size >= itemCount) ?? Math.max(itemCount, current)
}

function definitionColumns(
  byId: ReadonlyMap<string, DefinitionListItem>,
  pathname: string,
): ColumnDef<DefinitionListItem, unknown>[] {
  return [
    {
      id: 'label',
      accessorFn: (row) => `${row.label} ${row.id}`,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Definition" />,
      cell: ({ row }) => (
        <div id={row.original.id} className="scroll-mt-4">
          <div className="font-medium">{row.original.label}</div>
          <code className="text-muted-foreground text-xs">{row.original.id}</code>
        </div>
      ),
      meta: { label: 'Definition', sticky: 'left', enableColumnFilter: true },
    },
    {
      id: 'kind',
      accessorFn: (row) => row.kind,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Kind" />,
      cell: ({ row }) => KIND_LABEL[row.original.kind],
      filterFn: (row, _columnId, value) => row.original.kind === value,
      meta: { label: 'Kind' },
    },
    {
      id: 'surface',
      accessorFn: (row) => row.surfaces.map((surface) => SURFACE_LABEL[surface]).join(' '),
      header: ({ column }) => <DataTableColumnHeader column={column} title="Surface" />,
      cell: ({ row }) => row.original.surfaces.map((surface) => SURFACE_LABEL[surface]).join(', '),
      filterFn: (row, _columnId, value) =>
        typeof value === 'string' && row.original.surfaces.includes(value as DefinitionSurface),
      meta: { label: 'Surface' },
    },
    {
      id: 'unit',
      accessorFn: (row) => row.unit,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Unit" />,
      cell: ({ row }) => row.original.unit,
      meta: { label: 'Unit', enableColumnFilter: true },
    },
    {
      id: 'axis',
      accessorFn: (row) => (row.axis === 'none' ? '' : row.axis),
      header: ({ column }) => <DataTableColumnHeader column={column} title="Channel" />,
      cell: ({ row }) => (row.original.axis === 'none' ? '—' : row.original.axis),
      meta: { label: 'Channel', enableColumnFilter: true },
    },
    {
      id: 'grain',
      accessorFn: (row) => row.grain,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Grain" />,
      cell: ({ row }) => row.original.grain,
      meta: { label: 'Grain', enableColumnFilter: true },
    },
    {
      id: 'bucketDate',
      accessorFn: (row) => row.bucketDate,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Bucket date" />,
      cell: ({ row }) => row.original.bucketDate,
      meta: { label: 'Bucket date', enableColumnFilter: true },
    },
    {
      id: 'completionClock',
      accessorFn: (row) => row.completionClock,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Completion clock" />,
      cell: ({ row }) => row.original.completionClock,
      meta: { label: 'Completion clock', enableColumnFilter: true },
    },
    {
      id: 'review',
      accessorFn: (row) => REVIEW_LABEL[row.reviewStatus],
      header: ({ column }) => <DataTableColumnHeader column={column} title="Review" />,
      cell: ({ row }) =>
        row.original.reviewStatus === 'provisional-pending-sme' ? (
          <Badge variant="secondary">Provisional</Badge>
        ) : (
          REVIEW_LABEL[row.original.reviewStatus]
        ),
      meta: { label: 'Review', enableColumnFilter: true },
    },
    {
      id: 'inputs',
      accessorFn: (row) =>
        row.inputs.map((inputId) => byId.get(inputId)?.label ?? inputId).join(' '),
      header: ({ column }) => <DataTableColumnHeader column={column} title="Inputs" />,
      cell: ({ row }) =>
        row.original.inputs.length === 0
          ? '—'
          : row.original.inputs.map((inputId, index) => (
              <span key={inputId}>
                {index > 0 ? ', ' : ''}
                <Link to={{ pathname, hash: `#${inputId}` }} className="underline">
                  {byId.get(inputId)?.label ?? inputId}
                </Link>
              </span>
            )),
      meta: { label: 'Inputs', enableColumnFilter: true },
    },
    {
      id: 'summary',
      accessorFn: (row) => row.plainLanguage,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Summary" />,
      cell: ({ row }) => (
        <p className="max-w-md whitespace-normal text-sm leading-relaxed">
          {row.original.plainLanguage}
        </p>
      ),
      meta: { label: 'Summary', enableColumnFilter: true },
    },
  ]
}

export default function DefinitionsRoute() {
  const listQuery = useDefinitions()
  const location = useLocation()
  const [globalFilter, setGlobalFilter] = useState('')
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([])
  const [sorting, setSorting] = useState<SortingState>([{ id: 'label', desc: false }])
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: DEFAULT_PAGE_SIZE,
  })
  // The table resets the page index when filters change and always passes a new
  // object. Skip the update when the page did not move, or that reset renders forever.
  const onPaginationChange = useCallback<OnChangeFn<PaginationState>>((updater) => {
    setPagination((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      if (next.pageIndex === prev.pageIndex && next.pageSize === prev.pageSize) return prev
      return next
    })
  }, [])
  const pendingScrollId = useRef<string | null>(null)

  const items = useMemo(() => listQuery.data?.items ?? [], [listQuery.data])
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items])
  const columns = useMemo(
    () => definitionColumns(byId, location.pathname),
    [byId, location.pathname],
  )
  const filtersActive = globalFilter.trim().length > 0 || columnFilters.length > 0

  useEffect(() => {
    if (location.hash.length <= 1) {
      pendingScrollId.current = null
      return
    }
    let id: string
    try {
      id = decodeURIComponent(location.hash.slice(1))
    } catch {
      pendingScrollId.current = null
      return
    }
    pendingScrollId.current = id
    setGlobalFilter('')
    setColumnFilters([])
    setPagination((prev) => {
      const pageSize = pageSizeForTarget(items.length, prev.pageSize)
      if (prev.pageIndex === 0 && prev.pageSize === pageSize) return prev
      return { pageIndex: 0, pageSize }
    })
  }, [location.hash, location.key, items.length])

  useEffect(() => {
    const id = pendingScrollId.current
    if (id == null || listQuery.data == null) return
    if (globalFilter !== '' || columnFilters.length > 0) return
    const target = document.getElementById(id)
    if (target == null) return
    pendingScrollId.current = null
    target.scrollIntoView()
  }, [
    listQuery.data,
    location.hash,
    location.key,
    globalFilter,
    columnFilters,
    pagination.pageIndex,
    pagination.pageSize,
  ])

  if (listQuery.isError) {
    return (
      <QueryError message="Could not load definitions." onRetry={() => void listQuery.refetch()} />
    )
  }

  const kind = facetValue(columnFilters, 'kind')
  const surface = facetValue(columnFilters, 'surface')

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Metric definitions</h1>
        <p className="text-muted-foreground text-sm">
          KPIs, datapoints, and rules shared by the planner and the financial dashboards.
        </p>
      </div>
      {/* The catalog is fetched once. Sort, search, filters, and paging stay in the browser. */}
      <DataTable
        data={items}
        columns={columns}
        getRowId={(row) => row.id}
        accessibleName="Metric definitions"
        searchPlaceholder="Label, id, or summary…"
        globalFilter={globalFilter}
        onGlobalFilterChange={setGlobalFilter}
        columnFilters={columnFilters}
        onColumnFiltersChange={setColumnFilters}
        sorting={sorting}
        onSortingChange={setSorting}
        pagination={pagination}
        onPaginationChange={onPaginationChange}
        pageSize={pagination.pageSize}
        pageSizeOptions={[...PAGE_SIZES]}
        isLoading={listQuery.isLoading}
        loadingState={<Skeleton className="h-48 w-full" />}
        toolbar={
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="definitions-kind">Kind</Label>
              <Select
                value={kind}
                onValueChange={(value) =>
                  setColumnFilters((prev) => withFacet(prev, 'kind', value))
                }
              >
                <SelectTrigger id="definitions-kind" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="kpi">KPI</SelectItem>
                  <SelectItem value="datapoint">Datapoint</SelectItem>
                  <SelectItem value="rule">Rule</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="definitions-surface">Surface</Label>
              <Select
                value={surface}
                onValueChange={(value) =>
                  setColumnFilters((prev) => withFacet(prev, 'surface', value))
                }
              >
                <SelectTrigger id="definitions-surface" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="vcp">VCP</SelectItem>
                  <SelectItem value="financial">Financial</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </>
        }
        emptyState={
          <EmptyState
            icon={BookOpen}
            noFilterMatches={filtersActive}
            title={filtersActive ? 'No definitions match' : 'No definitions'}
            description={
              filtersActive ? 'Try a different search or filter.' : 'The catalog has no entries.'
            }
          />
        }
      />
    </div>
  )
}
