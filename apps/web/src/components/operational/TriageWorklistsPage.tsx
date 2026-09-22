import type {
  FinancialDashboardView,
  FinancialWorklistKind,
  FinancialWorklistResponse,
  FinancialWorklistRow,
} from '@quiver/types'
import { isFinancialWorklistKind } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
} from '@quiver/core-ui/components/data-table'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useFinancialWorklist } from '@/hooks/useFinancialDashboard'
import { useSessionQuery } from '@/hooks/useSession'
import { formatDate, formatUsdFromCents } from '@/lib/format'
import { pickShell } from '@/shells/pickShell'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

const WORKLIST_TABS: Array<{ kind: FinancialWorklistKind; label: string }> = [
  { kind: 'undelivered-devices', label: 'Undelivered devices' },
  { kind: 'stuck-appointments', label: 'Stuck appointments' },
  { kind: 'missing-serial', label: 'Missing serial' },
]

const DEFAULT_KIND: FinancialWorklistKind = 'undelivered-devices'
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const
const DEFAULT_PAGE_SIZE = 25

const SCHEDULED_DAY_FORMAT = {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
} as const

function formatScheduledDay(value: string | null): string {
  return formatDate(value, SCHEDULED_DAY_FORMAT)
}

function viewFromShell(
  shell: ReturnType<typeof pickShell> | null,
): FinancialDashboardView | null {
  if (shell === 'practice') return 'practice'
  if (shell === 'portfolio') return 'portfolio'
  return null
}

function parsePage(raw: string | null): number {
  if (raw == null) return 1
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
}

function parsePageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10)
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(parsed) ? parsed : DEFAULT_PAGE_SIZE
}

export function TriageWorklistsPage() {
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const principal = session?.principal
  const orgName = useActiveOrgName()
  const [searchParams, setSearchParams] = useSearchParams()
  const kindRaw = searchParams.get('kind')
  const kind = kindRaw != null && isFinancialWorklistKind(kindRaw) ? kindRaw : DEFAULT_KIND
  const page = parsePage(searchParams.get('page'))
  const pageSize = parsePageSize(searchParams.get('limit'))
  const shell = principal != null ? pickShell(principal, session?.impersonation ?? null) : null
  const view = viewFromShell(shell)
  const worklist = useFinancialWorklist(view ?? 'practice', kind, page, pageSize, view != null)

  function writeParams(next: { kind: FinancialWorklistKind; page: number; pageSize: number }) {
    const params: Record<string, string> = { kind: next.kind, page: String(next.page) }
    if (next.pageSize !== DEFAULT_PAGE_SIZE) params.limit = String(next.pageSize)
    setSearchParams(params, { replace: true })
  }

  function setKind(next: FinancialWorklistKind) {
    writeParams({ kind: next, page: 1, pageSize })
  }

  if (sessionLoading || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (view == null) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Triage worklists</h1>
        <p className="text-muted-foreground text-sm">
          Patient worklists are available in the practice and portfolio shells.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Triage worklists</h1>
        <p className="text-muted-foreground text-sm">
          {orgName} — undelivered devices, stuck appointments, and missing serials for the current
          month.
        </p>
      </div>
      <WorklistSection
        kind={kind}
        onKindChange={setKind}
        page={page}
        pageSize={pageSize}
        onPagingChange={(next) => writeParams({ kind, ...next })}
        worklist={worklist.data}
        isLoading={worklist.isLoading}
        isFetching={worklist.isFetching}
        isError={worklist.isError}
      />
    </div>
  )
}

function WorklistSection({
  kind,
  onKindChange,
  page,
  pageSize,
  onPagingChange,
  worklist,
  isLoading,
  isFetching,
  isError,
}: {
  kind: FinancialWorklistKind
  onKindChange: (kind: FinancialWorklistKind) => void
  page: number
  pageSize: number
  onPagingChange: (next: { page: number; pageSize: number }) => void
  worklist: FinancialWorklistResponse | undefined
  isLoading: boolean
  isFetching: boolean
  isError: boolean
}) {
  return (
    <section className="space-y-2">
      <Tabs value={kind} onValueChange={(value) => onKindChange(value as FinancialWorklistKind)}>
        <TabsList>
          {WORKLIST_TABS.map((tab) => (
            <TabsTrigger key={tab.kind} value={tab.kind}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {WORKLIST_TABS.map((tab) => (
          <TabsContent key={tab.kind} value={tab.kind}>
            {isError ? (
              <Alert variant="destructive">
                <AlertTitle>Could not load worklist</AlertTitle>
                <AlertDescription>Patient rows failed to load.</AlertDescription>
              </Alert>
            ) : null}
            {worklist != null && worklist.kind === tab.kind ? (
              <WorklistTable
                worklist={worklist}
                page={page}
                pageSize={pageSize}
                onPagingChange={onPagingChange}
                isLoading={isLoading}
                isFetching={isFetching}
              />
            ) : isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function worklistColumns(kind: FinancialWorklistKind): ColumnDef<FinancialWorklistRow>[] {
  const columns: ColumnDef<FinancialWorklistRow>[] = [
    {
      id: 'patient',
      accessorFn: (row) => row.patientDisplayName ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Patient" />,
      cell: ({ row }) => row.original.patientDisplayName ?? '—',
      meta: { label: 'Patient', enableColumnFilter: true },
    },
    {
      id: 'location',
      accessorKey: 'locationName',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
      cell: ({ row }) => row.original.locationName,
      meta: { label: 'Location', enableColumnFilter: true },
    },
  ]

  if (kind === 'stuck-appointments') {
    columns.push({
      id: 'scheduledAt',
      accessorFn: (row) => formatScheduledDay(row.scheduledAt),
      sortingFn: (a, b) => {
        const left = a.original.scheduledAt ?? ''
        const right = b.original.scheduledAt ?? ''
        return left.localeCompare(right)
      },
      header: ({ column }) => <DataTableColumnHeader column={column} title="Scheduled" />,
      cell: ({ row }) => (
        <span className="whitespace-nowrap">{formatScheduledDay(row.original.scheduledAt)}</span>
      ),
      meta: { label: 'Scheduled', enableColumnFilter: true },
    })
    columns.push({
      id: 'appointmentTypeName',
      accessorFn: (row) => row.appointmentTypeName ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
      cell: ({ row }) => row.original.appointmentTypeName ?? '—',
      meta: { label: 'Type', enableColumnFilter: true },
    })
    columns.push({
      id: 'visitStatus',
      accessorFn: (row) => row.visitStatus ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => row.original.visitStatus ?? '—',
      meta: { label: 'Status', enableColumnFilter: true },
    })
  }

  columns.push({
    id: 'amountCents',
    accessorFn: (row) => Number.parseInt(row.amountCents, 10) || 0,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
    cell: ({ row }) => (
      <span className="tabular-nums">{formatUsdFromCents(row.original.amountCents)}</span>
    ),
    meta: { label: 'Amount' },
  })

  if (kind === 'missing-serial') {
    columns.push({
      id: 'deviceSerialNumber',
      accessorFn: (row) => row.deviceSerialNumber ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Device serial" />,
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.deviceSerialNumber ?? '—'}</span>
      ),
      meta: { label: 'Device serial', enableColumnFilter: true },
    })
  }

  columns.push({
    id: 'suno',
    enableSorting: false,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Suno" />,
    cell: ({ row }) =>
      row.original.sunoUrl != null ? (
        <a
          href={row.original.sunoUrl}
          className="underline underline-offset-2"
          target="_blank"
          rel="noreferrer"
        >
          Open
        </a>
      ) : (
        '—'
      ),
    meta: { label: 'Suno' },
  })

  return columns
}

function WorklistTable({
  worklist,
  page,
  pageSize,
  onPagingChange,
  isLoading,
  isFetching,
}: {
  worklist: FinancialWorklistResponse
  page: number
  pageSize: number
  onPagingChange: (next: { page: number; pageSize: number }) => void
  isLoading: boolean
  isFetching: boolean
}) {
  const columns = useMemo(() => worklistColumns(worklist.kind), [worklist.kind])
  const pagination: PaginationState = { pageIndex: page - 1, pageSize }
  const pageCount =
    worklist.pageSize > 0 ? Math.max(1, Math.ceil(worklist.total / worklist.pageSize)) : 1
  const tab = WORKLIST_TABS.find((t) => t.kind === worklist.kind)
  const accessibleName = tab?.label ?? 'Worklist'

  if (!isLoading && worklist.items.length === 0) {
    return <p className="text-muted-foreground text-sm">Nothing in this worklist.</p>
  }

  return (
    <DataTable
      data={[...worklist.items]}
      columns={columns}
      getRowId={(row) => row.slug}
      accessibleName={accessibleName}
      searchPlaceholder="Filter patient, location, type, status…"
      isLoading={isLoading}
      isFetching={isFetching}
      emptyState={<div className="text-muted-foreground text-center text-sm">No matching rows.</div>}
      initialSorting={
        worklist.kind === 'stuck-appointments' ? [{ id: 'scheduledAt', desc: false }] : []
      }
      manualPagination
      pageCount={pageCount}
      rowCount={worklist.total}
      pageSize={pageSize}
      pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
      pagination={pagination}
      onPaginationChange={(updater) => {
        const next = typeof updater === 'function' ? updater(pagination) : updater
        onPagingChange({ page: next.pageIndex + 1, pageSize: next.pageSize })
      }}
    />
  )
}
