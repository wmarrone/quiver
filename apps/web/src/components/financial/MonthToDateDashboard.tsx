import type {
  FinancialDashboardView,
  FinancialForecastResponse,
  FinancialKpiLedgerKind,
  FinancialMonthToDateResponse,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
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
import { Link } from 'react-router-dom'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { useFinancialForecast, useFinancialMonthToDate } from '@/hooks/useFinancialDashboard'
import { formatUsdFromCents } from '@/lib/format'
import { FinancialKpiHelp } from '@/components/financial/FinancialKpiHelp'
import { FinancialKpiMonthChart } from '@/components/financial/FinancialKpiMonthChart'
import { FinancialRollupTable } from '@/components/financial/FinancialRollupTable'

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

  const title =
    view === 'portfolio' ? 'Portfolio financial dashboard' : 'Financial dashboard'

  if (sessionLoading || principal == null || monthToDate.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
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
        <KpiCard
          view={view}
          metric="invoiced"
          variant="gold"
          label="Invoiced"
          valueCents={data.totals.invoicedCents}
          daily={data.daily}
          canAccessPhi={principal.canAccessPhi}
        />
        <KpiCard
          view={view}
          metric="delivered"
          variant="forest"
          label="Delivered"
          valueCents={data.totals.deliveredCents}
          daily={data.daily}
          canAccessPhi={principal.canAccessPhi}
        />
        <KpiCard
          view={view}
          metric="collected"
          variant="nightfall"
          label="Collected"
          valueCents={data.totals.collectedCents}
          daily={data.daily}
          canAccessPhi={principal.canAccessPhi}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        Of delivered, unverified (no visit, service date already passed):{' '}
        {formatUsdFromCents(data.totals.deliveredUnverifiedCents)}. Adjustments this month:{' '}
        {formatUsdFromCents(data.totals.adjustmentCents)} (shown separately from collected cash).
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">By location</h2>
        <FinancialRollupTable nodes={data.nodes} />
      </section>

      <ForecastSection
        view={view}
        canAccessPhi={principal.canAccessPhi}
        forecast={forecast.data}
        isLoading={forecast.isLoading}
        isError={forecast.isError}
      />
    </div>
  )
}

function KpiCard({
  view,
  metric,
  variant,
  label,
  valueCents,
  daily,
  canAccessPhi,
}: {
  view: FinancialDashboardView
  metric: FinancialKpiLedgerKind
  variant: 'gold' | 'forest' | 'nightfall'
  label: string
  valueCents: string
  daily: FinancialMonthToDateResponse['daily']
  canAccessPhi: boolean
}) {
  return (
    <MetricCard variant={variant}>
      <MetricCardLabel className="flex items-center justify-between gap-1">
        {label}
        <FinancialKpiHelp metric={metric} />
      </MetricCardLabel>
      <MetricCardValue>{formatUsdFromCents(valueCents)}</MetricCardValue>
      <FinancialKpiMonthChart daily={daily} metric={metric} />
      {canAccessPhi ? (
        <p className="px-3.5 pt-1">
          <Link
            to={`/financial/${view}/${metric}`}
            className="text-muted-foreground text-xs underline underline-offset-2"
          >
            View invoices
          </Link>
        </p>
      ) : null}
    </MetricCard>
  )
}

function ForecastSection({
  view,
  canAccessPhi,
  forecast,
  isLoading,
  isError,
}: {
  view: FinancialDashboardView
  canAccessPhi: boolean
  forecast: FinancialForecastResponse | undefined
  isLoading: boolean
  isError: boolean
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle asChild>
          <h2>Forecast</h2>
        </CardTitle>
        <CardDescription>
          Remaining opportunity visits this month and sales still in the billing queue.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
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
              {canAccessPhi ? (
                <p>
                  <Link
                    to={`/financial/${view}/opportunity-visits`}
                    className="text-muted-foreground text-xs underline underline-offset-2"
                  >
                    View appointments
                  </Link>
                </p>
              ) : null}
              {forecast.opportunityVisits.length === 0 ? (
                <p className="text-muted-foreground text-sm">No remaining opportunity visits this month.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Location</TableHead>
                      <TableHead className="text-right">Visits</TableHead>
                      <TableHead className="text-right">Invoiced</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {forecast.opportunityVisits.map((row) => (
                      <TableRow key={row.locationSlug ?? 'unattributed'}>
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
              {canAccessPhi ? (
                <p>
                  <Link
                    to={`/financial/${view}/billing-queue`}
                    className="text-muted-foreground text-xs underline underline-offset-2"
                  >
                    View invoices
                  </Link>
                </p>
              ) : null}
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
      </CardContent>
    </Card>
  )
}
