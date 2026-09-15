import { useState } from 'react'
import type {
  FinancialDashboardView,
  FinancialForecastResponse,
  FinancialMonthToDateResponse,
  FinancialWorklistKind,
  FinancialWorklistResponse,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  MetricCard,
  MetricCardLabel,
  MetricCardValue,
} from '@quiver/core-ui/components/ui/metric-card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import {
  useFinancialForecast,
  useFinancialMonthToDate,
  useFinancialWorklist,
} from '@/hooks/useFinancialDashboard'
import { formatUsdFromCents } from '@/lib/format'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const WORKLIST_TABS: Array<{ kind: FinancialWorklistKind; label: string }> = [
  { kind: 'undelivered-devices', label: 'Undelivered devices' },
  { kind: 'stuck-appointments', label: 'Stuck appointments' },
  { kind: 'missing-serial', label: 'Missing serial' },
]

function monthTitle(year: number, month: number): string {
  const name = MONTH_NAMES[month - 1]
  return name != null ? `${name} ${year}` : `${year}-${month}`
}

function formatFreshness(data: FinancialMonthToDateResponse): string {
  const stamp =
    data.freshness.source === 'billing_file'
      ? data.freshness.lastBillingImportAt
      : data.freshness.lastSyncAt ?? data.freshness.lastBillingImportAt
  if (stamp == null) return 'Sync time unknown'
  const when = new Date(stamp)
  const label =
    data.freshness.source === 'billing_file'
      ? 'Last billing file'
      : data.freshness.source === 'harvest'
        ? 'Last harvest'
        : 'Last sync'
  return `${label}: ${when.toLocaleString()}`
}

export function MonthToDateDashboard({ view }: { view: FinancialDashboardView }) {
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const principal = session?.principal
  const orgName = useActiveOrgName()
  const monthToDate = useFinancialMonthToDate(view)
  const forecast = useFinancialForecast(view)
  const canAccessPhi = principal?.canAccessPhi === true
  const [worklistKind, setWorklistKind] = useState<FinancialWorklistKind>('undelivered-devices')
  const [worklistPage, setWorklistPage] = useState(1)
  const worklist = useFinancialWorklist(view, worklistKind, worklistPage, 25, canAccessPhi)

  const title =
    view === 'portfolio' ? 'Portfolio financial dashboard' : 'Financial dashboard'

  if (sessionLoading || principal == null || monthToDate.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (monthToDate.isError) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Alert variant="destructive">
          <AlertTitle>Could not load month-to-date</AlertTitle>
          <AlertDescription>
            Refresh the page. If this keeps happening, an operator can check CDR ingest freshness.
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  const data = monthToDate.data
  if (data == null) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground text-sm">No month-to-date figures for this organization.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground text-sm">
          {orgName} · {monthTitle(data.year, data.month)} month-to-date
        </p>
        <p className="text-muted-foreground text-xs">{formatFreshness(data)}</p>
      </div>

      <p className="text-muted-foreground max-w-3xl text-sm">
        Invoiced uses the invoice service date. Delivered uses device <code>delivered_at</code> or
        the completed visit&apos;s scheduled day — not the invoice date. Collected uses payment
        date. The three cards are not expected to match within a month.
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard variant="gold">
          <MetricCardLabel>Invoiced</MetricCardLabel>
          <MetricCardValue>{formatUsdFromCents(data.totals.invoicedCents)}</MetricCardValue>
        </MetricCard>
        <MetricCard variant="forest">
          <MetricCardLabel>Delivered</MetricCardLabel>
          <MetricCardValue>{formatUsdFromCents(data.totals.deliveredCents)}</MetricCardValue>
        </MetricCard>
        <MetricCard variant="nightfall">
          <MetricCardLabel>Collected</MetricCardLabel>
          <MetricCardValue>{formatUsdFromCents(data.totals.collectedCents)}</MetricCardValue>
        </MetricCard>
      </div>
      <p className="text-muted-foreground text-xs">
        Of delivered, unverified (no visit, service date already passed):{' '}
        {formatUsdFromCents(data.totals.deliveredUnverifiedCents)}. Adjustments this month:{' '}
        {formatUsdFromCents(data.totals.adjustmentCents)} (shown separately from collected cash).
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">By location</h2>
        {data.locations.length === 0 ? (
          <p className="text-muted-foreground text-sm">No locations in scope for this month.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Location</TableHead>
                <TableHead className="text-right">Invoiced</TableHead>
                <TableHead className="text-right">Delivered</TableHead>
                <TableHead className="text-right">Unverified</TableHead>
                <TableHead className="text-right">Collected</TableHead>
                <TableHead className="text-right">Adjustments</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.locations.map((row) => (
                <TableRow key={row.locationSlug ?? 'unattributed'}>
                  <TableCell>
                    {row.locationName}
                    {row.unattributed ? (
                      <span className="text-muted-foreground ml-1 text-xs">(no location on the invoice)</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatUsdFromCents(row.invoicedCents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatUsdFromCents(row.deliveredCents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatUsdFromCents(row.deliveredUnverifiedCents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatUsdFromCents(row.collectedCents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatUsdFromCents(row.adjustmentCents)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <ForecastSection forecast={forecast.data} isLoading={forecast.isLoading} isError={forecast.isError} />

      {canAccessPhi ? (
        <WorklistSection
          kind={worklistKind}
          onKindChange={(next) => {
            setWorklistKind(next)
            setWorklistPage(1)
          }}
          page={worklistPage}
          onPageChange={setWorklistPage}
          worklist={worklist.data}
          isLoading={worklist.isLoading}
          isError={worklist.isError}
        />
      ) : (
        <p className="text-muted-foreground text-sm">
          Patient worklists are hidden in this organization context.
        </p>
      )}
    </div>
  )
}

function ForecastSection({
  forecast,
  isLoading,
  isError,
}: {
  forecast: FinancialForecastResponse | undefined
  isLoading: boolean
  isError: boolean
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-medium">Forecast</h2>
      {isLoading ? <Skeleton className="h-32 w-full" /> : null}
      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load forecast</AlertTitle>
          <AlertDescription>Opportunity visits and the billing queue failed to load.</AlertDescription>
        </Alert>
      ) : null}
      {forecast != null ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Remaining opportunity visits</h3>
            {forecast.opportunityVisits.length === 0 ? (
              <p className="text-muted-foreground text-sm">No remaining opportunity visits this month.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">Visits</TableHead>
                    <TableHead className="text-right">Invoiced</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {forecast.opportunityVisits.map((row) => (
                    <TableRow key={`${row.locationSlug ?? 'unattributed'}:${row.scheduledDate}`}>
                      <TableCell className="tabular-nums">{row.scheduledDate}</TableCell>
                      <TableCell>{row.locationName}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.visitCount}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUsdFromCents(row.invoicedCents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Billing queue</h3>
            <p className="text-muted-foreground text-xs">
              Invoices still <code>ready_to_bill</code> or <code>in_billing</code> — not unpaid
              completed sales.
            </p>
            {forecast.billingQueue.length === 0 ? (
              <p className="text-muted-foreground text-sm">No invoices in the billing queue.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">Invoices</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {forecast.billingQueue.map((row) => (
                    <TableRow key={row.locationSlug ?? 'unattributed'}>
                      <TableCell>{row.locationName}</TableCell>
                      <TableCell className="text-right tabular-nums">{row.invoiceCount}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUsdFromCents(row.invoicedCents)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      ) : null}
    </section>
  )
}

function WorklistSection({
  kind,
  onKindChange,
  page,
  onPageChange,
  worklist,
  isLoading,
  isError,
}: {
  kind: FinancialWorklistKind
  onKindChange: (kind: FinancialWorklistKind) => void
  page: number
  onPageChange: (page: number) => void
  worklist: FinancialWorklistResponse | undefined
  isLoading: boolean
  isError: boolean
}) {
  const totalPages =
    worklist != null && worklist.pageSize > 0
      ? Math.max(1, Math.ceil(worklist.total / worklist.pageSize))
      : 1
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-medium">Triage worklists</h2>
      <Tabs
        value={kind}
        onValueChange={(value) => onKindChange(value as FinancialWorklistKind)}
      >
        <TabsList>
          {WORKLIST_TABS.map((tab) => (
            <TabsTrigger key={tab.kind} value={tab.kind}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {WORKLIST_TABS.map((tab) => (
          <TabsContent key={tab.kind} value={tab.kind}>
            {isLoading ? <Skeleton className="h-32 w-full" /> : null}
            {isError ? (
              <Alert variant="destructive">
                <AlertTitle>Could not load worklist</AlertTitle>
                <AlertDescription>Patient rows failed to load.</AlertDescription>
              </Alert>
            ) : null}
            {worklist != null && worklist.kind === tab.kind ? (
              <WorklistTable worklist={worklist} page={page} totalPages={totalPages} onPageChange={onPageChange} />
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function WorklistTable({
  worklist,
  page,
  totalPages,
  onPageChange,
}: {
  worklist: FinancialWorklistResponse
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  if (worklist.items.length === 0) {
    return <p className="text-muted-foreground text-sm">Nothing in this worklist.</p>
  }
  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Patient</TableHead>
            <TableHead>Location</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            {worklist.kind === 'stuck-appointments' ? <TableHead>Status</TableHead> : null}
            {worklist.kind === 'missing-serial' ? <TableHead>Device serial</TableHead> : null}
            <TableHead>Suno</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {worklist.items.map((row) => (
            <TableRow key={row.slug}>
              <TableCell>{row.patientDisplayName ?? '—'}</TableCell>
              <TableCell>{row.locationName}</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatUsdFromCents(row.amountCents)}
              </TableCell>
              {worklist.kind === 'stuck-appointments' ? (
                <TableCell>{row.visitStatus ?? '—'}</TableCell>
              ) : null}
              {worklist.kind === 'missing-serial' ? (
                <TableCell className="font-mono text-xs">{row.deviceSerialNumber ?? '—'}</TableCell>
              ) : null}
              <TableCell>
                {row.sunoUrl != null ? (
                  <a href={row.sunoUrl} className="underline underline-offset-2" target="_blank" rel="noreferrer">
                    Open
                  </a>
                ) : (
                  '—'
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <span className="text-muted-foreground text-sm">
          Page {page} of {totalPages} · {worklist.total} rows
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}
