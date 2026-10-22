import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  type FinancialDashboardView,
  type FinancialOpportunityVisitResponse,
  type FinancialOpportunityVisitRow,
} from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
} from '@quiver/core-ui/components/data-table'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useFinancialOpportunityVisits } from '@/hooks/useFinancialDashboard'
import { useSessionQuery } from '@/hooks/useSession'
import { canAccessFeature } from '@/lib/featureAccess'
import { formatDateTime, formatUsdFromCents } from '@/lib/format'
import {
  financialDashboardScopeFromSearch,
  parseFinancialPracticeSlug,
  mergeFinancialListSearch,
  withFinancialPracticeSlug,
} from '@/lib/financial/practiceScope'

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const
const DEFAULT_PAGE_SIZE = 25

function parsePage(raw: string | null): number {
  if (raw == null) return 1
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
}

function parsePageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10)
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(parsed) ? parsed : DEFAULT_PAGE_SIZE
}

function formatVisitStatus(status: string | null): string {
  if (status == null || status.length === 0) return '—'
  return status.replace(/_/g, ' ')
}

export function OpportunityVisitsPage({ view }: { view: FinancialDashboardView }) {
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const principal = session?.principal
  const orgName = useActiveOrgName()
  const [searchParams, setSearchParams] = useSearchParams()
  const page = parsePage(searchParams.get('page'))
  const pageSize = parsePageSize(searchParams.get('limit'))
  const practiceSlug =
    view === 'portfolio' ? parseFinancialPracticeSlug(searchParams.get('practiceSlug')) : undefined
  const scope = view === 'portfolio' ? financialDashboardScopeFromSearch(searchParams) : undefined
  const list = useFinancialOpportunityVisits(view, page, pageSize, true, scope)

  function writePaging(next: { page: number; pageSize: number }) {
    setSearchParams(
      mergeFinancialListSearch({
        page: next.page,
        pageSize: next.pageSize,
        defaultPageSize: DEFAULT_PAGE_SIZE,
        practiceSlug,
      }),
      { replace: true },
    )
  }

  if (sessionLoading || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-muted-foreground text-sm">
          <Link
            to={withFinancialPracticeSlug(`/financial/${view}`, practiceSlug)}
            className="underline underline-offset-2"
          >
            Financial dashboard
          </Link>
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          Opportunity appointments this month
        </h1>
        <p className="text-muted-foreground text-sm">
          {orgName} — remaining visits this month that Suno marked as an opportunity, or whose type
          is Testing or Test and Fit.
        </p>
      </div>
      {list.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load appointments</AlertTitle>
          <AlertDescription>
            Refresh the page. If this keeps happening, check CDR freshness.
          </AlertDescription>
        </Alert>
      ) : null}
      {list.isLoading && list.data == null ? <Skeleton className="h-48 w-full" /> : null}
      {list.data != null ? (
        <OpportunityTable
          data={list.data}
          page={page}
          pageSize={pageSize}
          onPagingChange={writePaging}
          isLoading={list.isLoading}
          isFetching={list.isFetching}
        />
      ) : null}
    </div>
  )
}

function OpportunityTable({
  data,
  page,
  pageSize,
  onPagingChange,
  isLoading,
  isFetching,
}: {
  data: FinancialOpportunityVisitResponse
  page: number
  pageSize: number
  onPagingChange: (next: { page: number; pageSize: number }) => void
  isLoading: boolean
  isFetching: boolean
}) {
  const features = useFeatureAccessQuery()
  const canOpenClinical = canAccessFeature(features.data, 'cdr.clinical-review.read')
  const columns = useMemo(() => opportunityColumns(canOpenClinical), [canOpenClinical])
  const pagination: PaginationState = { pageIndex: page - 1, pageSize }
  const pageCount = data.pageSize > 0 ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  if (!isLoading && data.items.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">No upcoming opportunity visits this month.</p>
    )
  }

  return (
    <DataTable
      data={[...data.items]}
      columns={columns}
      getRowId={(row) => row.slug}
      accessibleName="Opportunity appointments"
      searchPlaceholder="Filter patient or location…"
      isLoading={isLoading}
      isFetching={isFetching}
      emptyState={
        <div className="text-muted-foreground text-center text-sm">No matching rows.</div>
      }
      manualPagination
      pageCount={pageCount}
      rowCount={data.total}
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

function opportunityColumns(canOpenClinical: boolean): ColumnDef<FinancialOpportunityVisitRow>[] {
  return [
    {
      id: 'patient',
      accessorFn: (row) => row.patientDisplayName ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Patient" />,
      cell: ({ row }) => {
        const name = row.original.patientDisplayName ?? '—'
        if (canOpenClinical) {
          return (
            <Link
              to={`/clinical-review/${encodeURIComponent(row.original.patientSlug)}`}
              className="text-primary hover:underline"
            >
              {name}
            </Link>
          )
        }
        return name
      },
      meta: { label: 'Patient', enableColumnFilter: true },
    },
    {
      id: 'appointment',
      accessorFn: (row) => row.ehrId ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Appointment" />,
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.ehrId ?? '—'}</span>,
      meta: { label: 'Appointment', enableColumnFilter: true },
    },
    {
      id: 'type',
      accessorFn: (row) => row.appointmentTypeName ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
      cell: ({ row }) => row.original.appointmentTypeName ?? '—',
      meta: { label: 'Type', enableColumnFilter: true },
    },
    {
      id: 'scheduledAt',
      accessorFn: (row) => row.scheduledAt ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Scheduled" />,
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-xs">
          {formatDateTime(row.original.scheduledAt)}
        </span>
      ),
      meta: { label: 'Scheduled' },
    },
    {
      id: 'location',
      accessorKey: 'locationName',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
      cell: ({ row }) => row.original.locationName,
      meta: { label: 'Location', enableColumnFilter: true },
    },
    {
      id: 'status',
      accessorFn: (row) => row.visitStatus ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => formatVisitStatus(row.original.visitStatus),
      meta: { label: 'Status', enableColumnFilter: true },
    },
    {
      id: 'amountCents',
      accessorFn: (row) => Number.parseInt(row.amountCents, 10) || 0,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Invoiced" />,
      cell: ({ row }) => (
        <span className="tabular-nums">{formatUsdFromCents(row.original.amountCents)}</span>
      ),
      meta: { label: 'Invoiced' },
    },
    {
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
    },
  ]
}
