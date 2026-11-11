import { definitionById, FINANCIAL_KPI_ENTRY_IDS } from '@quiver/definitions'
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
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { useFinancialForecast, useFinancialMonthToDate } from '@/hooks/useFinancialDashboard'
import { formatUsdFromCents } from '@/lib/format'
import {
  financialDashboardScopeFromSearch,
  parseFinancialPracticeSlug,
  withFinancialPracticeSlug,
} from '@/lib/financial/practiceScope'
import { FinancialKpiHelp } from '@/components/financial/FinancialKpiHelp'
import { FinancialKpiMonthChart } from '@/components/financial/FinancialKpiMonthChart'
import { FinancialRollupTable } from '@/components/financial/FinancialRollupTable'

const invoicedHelp = definitionById(FINANCIAL_KPI_ENTRY_IDS.invoiced)
const deliveredHelp = definitionById(FINANCIAL_KPI_ENTRY_IDS.delivered)
const collectedHelp = definitionById(FINANCIAL_KPI_ENTRY_IDS.collected)
const opportunityVisitsHelp = definitionById('financial.upcoming-opportunity-visits')
const upcomingInvoicedHelp = definitionById('financial.upcoming-invoiced')
const billingQueueHelp = definitionById('financial.billing-queue')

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
      : (data.freshness.lastSyncAt ?? data.freshness.lastBillingImportAt)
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
  const [searchParams] = useSearchParams()
  const scope = view === 'portfolio' ? financialDashboardScopeFromSearch(searchParams) : undefined
  const practiceSlug =
    view === 'portfolio' ? parseFinancialPracticeSlug(searchParams.get('practiceSlug')) : undefined
  const monthToDate = useFinancialMonthToDate(view, scope)
  const forecast = useFinancialForecast(view, scope)

  const title = view === 'portfolio' ? 'Portfolio financial dashboard' : 'Financial dashboard'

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
  const scopedPracticeName =
    practiceSlug == null
      ? null
      : (data?.nodes.find((n) => n.kind === 'practice' && n.slug === practiceSlug)?.name ??
        data?.nodes.find((n) => n.parentId == null)?.name ??
        null)
  if (data == null) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-muted-foreground text-sm">
          No month-to-date figures for this organization.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        {practiceSlug != null ? (
          <p className="text-muted-foreground text-sm">
            <Link to="/financial/portfolio" className="underline underline-offset-2">
              All practices
            </Link>
          </p>
        ) : null}
        <h1 className="text-2xl font-semibold tracking-tight">
          {monthTitle(data.year, data.month)} month-to-date
        </h1>
        <p className="text-foreground text-sm font-medium">{title}</p>
        <p className="text-muted-foreground text-sm">{scopedPracticeName ?? orgName}</p>
        <p className="text-muted-foreground text-xs">{formatFreshness(data)}</p>
      </div>

      <p className="text-muted-foreground max-w-3xl text-sm">
        Invoiced and Delivered are before tax. Invoiced uses the invoice service date. Delivered is
        a device on its delivery date, a completed visit on its visit date (the scheduled day when
        that date is blank), or a service with no visit on the service date. Collected includes tax
        and uses payment date. The three cards are not expected to match within a month.
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard
          view={view}
          metric="invoiced"
          variant="gold"
          label={invoicedHelp.label}
          valueCents={data.totals.invoicedCents}
          daily={data.daily}
          canAccessPhi={principal.canAccessPhi}
          practiceSlug={practiceSlug}
        />
        <KpiCard
          view={view}
          metric="delivered"
          variant="forest"
          label={deliveredHelp.label}
          valueCents={data.totals.deliveredCents}
          daily={data.daily}
          canAccessPhi={principal.canAccessPhi}
          practiceSlug={practiceSlug}
        />
        <KpiCard
          view={view}
          metric="collected"
          variant="nightfall"
          label={collectedHelp.label}
          valueCents={data.totals.collectedCents}
          daily={data.daily}
          canAccessPhi={principal.canAccessPhi}
          practiceSlug={practiceSlug}
          extras={[
            {
              label: 'on Draft',
              cents: data.totals.draftPaymentsCents,
              href: withFinancialPracticeSlug(`/financial/${view}/draft-payments`, practiceSlug),
              viewLabel: 'View draft-sale payments',
            },
            {
              label: 'Refunded',
              cents: data.totals.refundsCents,
              href: withFinancialPracticeSlug(`/financial/${view}/refunds`, practiceSlug),
              viewLabel: 'View refunds',
            },
          ]}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        Of delivered, unverified (no visit, service date already passed):{' '}
        {formatUsdFromCents(data.totals.deliveredUnverifiedCents)}. Adjustments this month:{' '}
        {formatUsdFromCents(data.totals.adjustmentCents)} (shown separately from collected cash).
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">By location</h2>
        <FinancialRollupTable
          nodes={data.nodes}
          practiceViewHref={
            view === 'portfolio' && practiceSlug == null
              ? (slug) => withFinancialPracticeSlug('/financial/portfolio', slug)
              : undefined
          }
        />
      </section>

      <ForecastSection
        view={view}
        canAccessPhi={principal.canAccessPhi}
        forecast={forecast.data}
        isLoading={forecast.isLoading}
        isError={forecast.isError}
        practiceSlug={practiceSlug}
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
  practiceSlug,
  extras,
}: {
  view: FinancialDashboardView
  metric: FinancialKpiLedgerKind
  variant: 'gold' | 'forest' | 'nightfall'
  label: string
  valueCents: string
  daily: FinancialMonthToDateResponse['daily']
  canAccessPhi: boolean
  practiceSlug?: string
  extras?: readonly {
    label: string
    cents: string
    href: string
    viewLabel: string
  }[]
}) {
  return (
    <MetricCard variant={variant}>
      <MetricCardLabel className="flex items-center justify-between gap-1">
        {label}
        <FinancialKpiHelp metric={metric} />
      </MetricCardLabel>
      <div className="flex min-h-12 items-start justify-between gap-3 px-3.5">
        <MetricCardValue className="px-0">{formatUsdFromCents(valueCents)}</MetricCardValue>
        {extras != null && extras.length > 0 ? (
          <div className="text-muted-foreground space-y-0.5 pt-0.5 text-right text-xs leading-snug">
            {extras.map((extra) => {
              const amount = formatUsdFromCents(extra.cents)
              return (
                <p key={extra.label}>
                  {extra.label}:{' '}
                  {canAccessPhi ? (
                    <Link
                      to={extra.href}
                      aria-label={extra.viewLabel}
                      className="tabular-nums underline underline-offset-2"
                    >
                      {amount}
                    </Link>
                  ) : (
                    <span className="tabular-nums">{amount}</span>
                  )}
                </p>
              )
            })}
          </div>
        ) : null}
      </div>
      <FinancialKpiMonthChart daily={daily} metric={metric} />
      {canAccessPhi ? (
        <p className="px-3.5 pt-1">
          <Link
            to={withFinancialPracticeSlug(`/financial/${view}/${metric}`, practiceSlug)}
            className="text-muted-foreground text-xs underline underline-offset-2"
          >
            View invoices
          </Link>
        </p>
      ) : null}
    </MetricCard>
  )
}

function ForecastPanel({
  title,
  description,
  link,
  empty,
  emptyIsEmpty,
  children,
}: {
  title: string
  description: string
  link: { to: string; label: string } | null
  empty: string
  emptyIsEmpty: boolean
  children: ReactNode
}) {
  return (
    <div className="min-w-0 space-y-2 lg:row-span-4 lg:grid lg:grid-rows-subgrid lg:gap-2 lg:space-y-0">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-muted-foreground text-xs">{description}</p>
      {link != null ? (
        <p>
          <Link to={link.to} className="text-muted-foreground text-xs underline underline-offset-2">
            {link.label}
          </Link>
        </p>
      ) : (
        <p className="h-4" aria-hidden />
      )}
      {emptyIsEmpty ? <p className="text-muted-foreground text-sm">{empty}</p> : children}
    </div>
  )
}

function ForecastSection({
  view,
  canAccessPhi,
  forecast,
  isLoading,
  isError,
  practiceSlug,
}: {
  view: FinancialDashboardView
  canAccessPhi: boolean
  forecast: FinancialForecastResponse | undefined
  isLoading: boolean
  isError: boolean
  practiceSlug?: string
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle asChild>
          <h2>Forecast</h2>
        </CardTitle>
        <CardDescription>
          {opportunityVisitsHelp.label}, later-this-month invoiced sales, and the{' '}
          {billingQueueHelp.label.toLowerCase()}. These lists can overlap; they do not partition the
          same dollars.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? <Skeleton className="h-32 w-full" /> : null}
        {isError ? (
          <Alert variant="destructive">
            <AlertTitle>Could not load forecast</AlertTitle>
            <AlertDescription>
              Opportunity visits, upcoming invoiced, and the billing queue failed to load.
            </AlertDescription>
          </Alert>
        ) : null}
        {forecast != null ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:grid-rows-[auto_auto_auto_minmax(0,1fr)]">
            <ForecastPanel
              title={opportunityVisitsHelp.label}
              description={opportunityVisitsHelp.plainLanguage}
              link={
                canAccessPhi
                  ? {
                      to: withFinancialPracticeSlug(
                        `/financial/${view}/opportunity-visits`,
                        practiceSlug,
                      ),
                      label: 'View appointments',
                    }
                  : null
              }
              empty="No upcoming opportunity visits this month."
              emptyIsEmpty={forecast.opportunityVisits.length === 0}
            >
              <Table
                accessibleName={opportunityVisitsHelp.label}
                containerClassName="border-0 bg-transparent shadow-none"
              >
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
            </ForecastPanel>
            <ForecastPanel
              title={upcomingInvoicedHelp.label}
              description={upcomingInvoicedHelp.plainLanguage}
              link={
                canAccessPhi
                  ? {
                      to: withFinancialPracticeSlug(
                        `/financial/${view}/upcoming-invoiced`,
                        practiceSlug,
                      ),
                      label: 'View invoices',
                    }
                  : null
              }
              empty="No upcoming invoiced sales this month."
              emptyIsEmpty={forecast.upcomingInvoiced.length === 0}
            >
              <Table
                accessibleName={upcomingInvoicedHelp.label}
                containerClassName="border-0 bg-transparent shadow-none"
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>Location</TableHead>
                    <TableHead className="text-right">Invoices</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {forecast.upcomingInvoiced.map((row) => (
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
            </ForecastPanel>
            <ForecastPanel
              title={billingQueueHelp.label}
              description={billingQueueHelp.plainLanguage}
              link={
                canAccessPhi
                  ? {
                      to: withFinancialPracticeSlug(
                        `/financial/${view}/billing-queue`,
                        practiceSlug,
                      ),
                      label: 'View invoices',
                    }
                  : null
              }
              empty="No invoices in the billing queue."
              emptyIsEmpty={forecast.billingQueue.length === 0}
            >
              <Table
                accessibleName={billingQueueHelp.label}
                containerClassName="border-0 bg-transparent shadow-none"
              >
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
            </ForecastPanel>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
