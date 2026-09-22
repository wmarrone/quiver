import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  isFinancialLedgerKind,
  type FinancialDashboardView,
  type FinancialLedgerChild,
  type FinancialLedgerKind,
  type FinancialLedgerResponse,
  type FinancialLedgerRow,
} from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
  type PaginationState,
} from '@quiver/core-ui/components/data-table'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useFinancialLedger } from '@/hooks/useFinancialDashboard'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useSessionQuery } from '@/hooks/useSession'
import { canAccessFeature } from '@/lib/featureAccess'
import { formatDate, formatUsdFromCents } from '@/lib/format'
import { downloadLedgerCsv, ledgerServiceDate } from '@/lib/financial/ledgerCsv'
import {
  financialDashboardScopeFromSearch,
  parseFinancialPracticeSlug,
  mergeFinancialListSearch,
  withFinancialPracticeSlug,
} from '@/lib/financial/practiceScope'
import { useApiClient } from '@/providers/ApiClientProvider'

const ALL_PAGE_SIZE = -1
const PAGE_SIZE_OPTIONS = [25, 50, 100, ALL_PAGE_SIZE] as const
const DEFAULT_PAGE_SIZE = 25
const PAGE_SIZE_LABELS: Record<number, string> = { [ALL_PAGE_SIZE]: 'All' }

const TITLES: Record<FinancialLedgerKind, string> = {
  invoiced: 'Invoiced invoices this month',
  delivered: 'Delivered invoices this month',
  collected: 'Collected invoices this month',
  'draft-payments': 'Draft-sale payments this month',
  refunds: 'Refunds this month',
  'billing-queue': 'Billing queue invoices',
  'upcoming-invoiced': 'Upcoming invoiced this month',
}

const LEDGER_SUBTITLES: Record<FinancialLedgerKind, string> = {
  invoiced: 'Dollars that fed this month-to-date card, grouped by invoice.',
  delivered: 'Dollars that fed this month-to-date card, grouped by invoice.',
  collected: 'Dollars that fed this month-to-date card, grouped by invoice.',
  'draft-payments':
    'Payments on sales that are still Draft. These dollars follow the payment day, not the service date. They are not inside Collected. Payments (this month) is inbound cash on that sale, not a signed net.',
  refunds:
    'Refunds already subtracted from Collected, grouped by invoice. These dollars follow the payment day. The Service date column is still the sale’s service date. Payments (this month) is inbound cash on that sale this month — not this list’s refund outflow.',
  'billing-queue':
    'Sales still ready to bill or in billing, grouped by invoice. This is not unpaid completed sales, and it is not a month-to-date card.',
  'upcoming-invoiced':
    'Invoices whose service date is still this month, after today. This is not the Invoiced card, and it is not the billing queue.',
}

function isPaymentLedgerKind(kind: FinancialLedgerKind): boolean {
  return kind === 'collected' || kind === 'draft-payments' || kind === 'refunds'
}

const EMPTY_LEDGER: Record<FinancialLedgerKind, string> = {
  invoiced: 'No invoices contributed to this card this month.',
  delivered: 'No invoices contributed to this card this month.',
  collected: 'No invoices contributed to this card this month.',
  'draft-payments': 'No payments on draft sales this month.',
  refunds: 'No refunds on live sales this month.',
  'billing-queue': 'No invoices in the billing queue.',
  'upcoming-invoiced': 'No invoices with a later service date this month.',
}

function parsePage(raw: string | null): number {
  if (raw == null) return 1
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
}

function parsePageSize(raw: string | null): number {
  if (raw?.trim().toLowerCase() === 'all') return ALL_PAGE_SIZE
  const parsed = Number.parseInt(raw ?? '', 10)
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(parsed) ? parsed : DEFAULT_PAGE_SIZE
}

function childLabel(child: FinancialLedgerChild): string {
  const text = child.description?.trim()
  return text != null && text.length > 0 ? text : '—'
}

export function InvoiceLedgerPage({ view }: { view: FinancialDashboardView }) {
  const { metric: metricParam } = useParams()
  const metric =
    metricParam != null && isFinancialLedgerKind(metricParam) ? metricParam : null
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const principal = session?.principal
  const orgName = useActiveOrgName()
  const [searchParams, setSearchParams] = useSearchParams()
  const page = parsePage(searchParams.get('page'))
  const pageSize = parsePageSize(searchParams.get('limit'))
  const practiceSlug =
    view === 'portfolio' ? parseFinancialPracticeSlug(searchParams.get('practiceSlug')) : undefined
  const scope = view === 'portfolio' ? financialDashboardScopeFromSearch(searchParams) : undefined
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const ledger = useFinancialLedger(
    view,
    metric ?? 'invoiced',
    page,
    pageSize,
    metric != null,
    scope,
  )
  const [csvBusy, setCsvBusy] = useState(false)
  const [csvError, setCsvError] = useState(false)

  async function downloadCsv() {
    if (metric == null || ledger.data == null || ledger.data.total === 0) return
    setCsvBusy(true)
    setCsvError(false)
    try {
      const haveAll = ledger.data.items.length === ledger.data.total
      const rows = haveAll
        ? ledger.data.items
        : (
            await client.financialDashboard.getLedger(
              view,
              { ...scope, kind: metric, page: 1, limit: 'all' },
              xOrgContext,
            )
          ).items
      downloadLedgerCsv(metric, rows, practiceSlug)
    } catch {
      setCsvError(true)
    } finally {
      setCsvBusy(false)
    }
  }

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

  if (metric == null) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Invoice ledger</h1>
        <p className="text-muted-foreground text-sm">Unknown metric.</p>
        <Link
          to={withFinancialPracticeSlug(`/financial/${view}`, practiceSlug)}
          className="text-sm underline underline-offset-2"
        >
          Back to dashboard
        </Link>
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
        <h1 className="text-2xl font-semibold tracking-tight">{TITLES[metric]}</h1>
        <p className="text-muted-foreground text-sm">
          {orgName} — {LEDGER_SUBTITLES[metric]}
        </p>
      </div>
      {ledger.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load invoices</AlertTitle>
          <AlertDescription>Refresh the page. If this keeps happening, check CDR freshness.</AlertDescription>
        </Alert>
      ) : null}
      {csvError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not download CSV</AlertTitle>
          <AlertDescription>Try again. If this keeps happening, check CDR freshness.</AlertDescription>
        </Alert>
      ) : null}
      {ledger.isLoading && ledger.data == null ? <Skeleton className="h-48 w-full" /> : null}
      {ledger.data != null ? (
        <LedgerTable
          ledger={ledger.data}
          page={page}
          pageSize={pageSize}
          onPagingChange={writePaging}
          onDownloadCsv={downloadCsv}
          csvBusy={csvBusy}
          isLoading={ledger.isLoading}
          isFetching={ledger.isFetching}
        />
      ) : null}
    </div>
  )
}

function LedgerTable({
  ledger,
  page,
  pageSize,
  onPagingChange,
  onDownloadCsv,
  csvBusy,
  isLoading,
  isFetching,
}: {
  ledger: FinancialLedgerResponse
  page: number
  pageSize: number
  onPagingChange: (next: { page: number; pageSize: number }) => void
  onDownloadCsv: () => void
  csvBusy: boolean
  isLoading: boolean
  isFetching: boolean
}) {
  const features = useFeatureAccessQuery()
  const canOpenClinical = canAccessFeature(features.data, 'cdr.clinical-review.read')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const columns = useMemo(
    () => ledgerColumns(ledger.kind, canOpenClinical, expanded, setExpanded),
    [ledger.kind, canOpenClinical, expanded],
  )
  const pagination: PaginationState = {
    pageIndex: pageSize === ALL_PAGE_SIZE ? 0 : page - 1,
    pageSize,
  }
  const pageCount =
    pageSize === ALL_PAGE_SIZE || pageSize < 1
      ? 1
      : Math.max(1, Math.ceil(ledger.total / pageSize))

  if (!isLoading && ledger.items.length === 0) {
    return <p className="text-muted-foreground text-sm">{EMPTY_LEDGER[ledger.kind]}</p>
  }

  return (
    <DataTable
      data={[...ledger.items]}
      columns={columns}
      getRowId={(row) => row.slug}
      accessibleName={TITLES[ledger.kind]}
      searchPlaceholder="Filter patient or location…"
      toolbarEnd={
        <Button
          type="button"
          variant="outline"
          disabled={csvBusy || ledger.total === 0}
          onClick={onDownloadCsv}
        >
          {csvBusy ? 'Downloading…' : 'Download CSV'}
        </Button>
      }
      isLoading={isLoading}
      isFetching={isFetching}
      emptyState={<div className="text-muted-foreground text-center text-sm">No matching rows.</div>}
      manualPagination
      pageCount={pageCount}
      rowCount={ledger.total}
      pageSize={pageSize}
      pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
      pageSizeLabels={PAGE_SIZE_LABELS}
      pagination={pagination}
      onPaginationChange={(updater) => {
        const next = typeof updater === 'function' ? updater(pagination) : updater
        const nextSize = next.pageSize
        onPagingChange({
          page: nextSize === ALL_PAGE_SIZE ? 1 : next.pageIndex + 1,
          pageSize: nextSize,
        })
      }}
    />
  )
}

function ledgerColumns(
  kind: FinancialLedgerKind,
  canOpenClinical: boolean,
  expanded: ReadonlySet<string>,
  setExpanded: (next: ReadonlySet<string>) => void,
): ColumnDef<FinancialLedgerRow>[] {
  return [
    {
      id: 'patient',
      accessorFn: (row) => row.patientDisplayName ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Patient" />,
      cell: ({ row }) => row.original.patientDisplayName ?? '—',
      meta: { label: 'Patient', enableColumnFilter: true },
    },
    {
      id: 'invoice',
      accessorFn: (row) => row.ehrId ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Invoice" />,
      cell: ({ row }) => {
        const label = row.original.ehrId ?? '—'
        if (canOpenClinical && row.original.invoiceSlug != null) {
          return (
            <Link
              to={`/clinical-review/invoices/${encodeURIComponent(row.original.invoiceSlug)}`}
              className="text-primary font-mono text-xs hover:underline"
            >
              {label}
            </Link>
          )
        }
        if (canOpenClinical && row.original.invoiceSlug == null) {
          return (
            <Link
              to={`/clinical-review/payments/${encodeURIComponent(row.original.slug)}`}
              className="text-primary font-mono text-xs hover:underline"
            >
              {label}
            </Link>
          )
        }
        return <span className="font-mono text-xs">{label}</span>
      },
      meta: { label: 'Invoice', enableColumnFilter: true },
    },
    {
      id: 'issuedAt',
      accessorFn: (row) => row.issuedAt ?? '',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Service date" />,
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-xs">
          {formatDate(ledgerServiceDate(row.original.issuedAt) || null)}
        </span>
      ),
      meta: { label: 'Service date' },
    },
    {
      id: 'location',
      accessorKey: 'locationName',
      header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
      cell: ({ row }) => row.original.locationName,
      meta: { label: 'Location', enableColumnFilter: true },
    },
    {
      id: 'amountCents',
      accessorFn: (row) => Number.parseInt(row.amountCents, 10) || 0,
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={kind === 'billing-queue' ? 'Amount' : 'This card'}
        />
      ),
      cell: ({ row }) => (
        <span className="tabular-nums">{formatUsdFromCents(row.original.amountCents)}</span>
      ),
      meta: { label: kind === 'billing-queue' ? 'Amount' : 'This card' },
    },
    {
      id: 'relatedPaymentCents',
      accessorFn: (row) => Number.parseInt(row.relatedPaymentCents, 10) || 0,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Payments (this month)" />,
      cell: ({ row }) => (
        <span className="tabular-nums">{formatUsdFromCents(row.original.relatedPaymentCents)}</span>
      ),
      meta: { label: 'Payments (this month)' },
    },
    {
      id: 'relatedAdjustmentCents',
      accessorFn: (row) => Number.parseInt(row.relatedAdjustmentCents, 10) || 0,
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Adjustments (this month)" />
      ),
      cell: ({ row }) => (
        <span className="tabular-nums">{formatUsdFromCents(row.original.relatedAdjustmentCents)}</span>
      ),
      meta: { label: 'Adjustments (this month)' },
    },
    {
      id: 'lines',
      enableSorting: false,
      header: ({ column }) => <DataTableColumnHeader column={column} title="Lines" />,
      cell: ({ row }) => {
        const children = row.original.children
        if (children.length <= 1) {
          return children.length === 1 ? (
            <span className="text-muted-foreground text-xs">
              {childLabel(children[0]!)}{' '}
              <span className="tabular-nums">{formatUsdFromCents(children[0]!.amountCents)}</span>
            </span>
          ) : (
            '—'
          )
        }
        const open = expanded.has(row.original.slug)
        return (
          <div className="space-y-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto px-1 py-0 text-xs"
              onClick={() => {
                const next = new Set(expanded)
                if (open) next.delete(row.original.slug)
                else next.add(row.original.slug)
                setExpanded(next)
              }}
            >
              {open
                ? 'Hide'
                : `Show ${children.length} ${isPaymentLedgerKind(kind) ? 'payments' : 'lines'}`}
            </Button>
            {open ? (
              <ul className="text-muted-foreground space-y-0.5 text-xs">
                {children.map((child) => (
                  <li key={child.slug}>
                    {childLabel(child)}{' '}
                    <span className="tabular-nums">{formatUsdFromCents(child.amountCents)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )
      },
      meta: { label: 'Lines' },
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
