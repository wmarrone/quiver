import type { TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import { toProviderHoursTrendChartData } from '@/components/vcp/vcpProviderHoursTrendData'
import type { ArchimedesLeverKey, VcpPlannerActualsResponse } from '@quiver/types'

export type ArchimedesTrendMetricKey =
  | Extract<
      ArchimedesLeverKey,
      'availNew' | 'repurchaseRate' | 'availableHours' | 'declineRate' | 'activeDatabase'
    >
  | 'revenue'

export type ArchimedesTrendDefinition = {
  title: string
  valueLabel: string
  ariaLabel: string
  secondaryValueLabel?: string
  secondaryFormatTooltipValue?: (value: number) => string
  /** When true, secondary series shares the primary Y-axis (same units). */
  secondarySharesLeftAxis?: boolean
  hasSeries: (actuals: VcpPlannerActualsResponse) => boolean
  description: (actuals: VcpPlannerActualsResponse) => string
  toChartData: (actuals: VcpPlannerActualsResponse) => TrendLineChartPoint[]
}

function formatSnapshotMonthLabel(periodEnd: string): string {
  const date = new Date(`${periodEnd}T00:00:00.000Z`)
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

function periodLabel(actuals: VcpPlannerActualsResponse): string {
  return `${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon})`
}

function formatDeclineRateTooltip(value: number): string {
  return `${value.toLocaleString()}%`
}

function formatCountTooltip(value: number): string {
  return value.toLocaleString()
}

const LEVER_TREND_KEYS = [
  'availNew',
  'repurchaseRate',
  'availableHours',
  'declineRate',
  'activeDatabase',
] as const satisfies readonly ArchimedesTrendMetricKey[]

export function isArchimedesLeverTrendKey(
  key: ArchimedesLeverKey,
): key is Extract<ArchimedesTrendMetricKey, ArchimedesLeverKey> {
  return (LEVER_TREND_KEYS as readonly string[]).includes(key)
}

export const ARCHIMEDES_TREND_DEFINITIONS: Record<
  ArchimedesTrendMetricKey,
  ArchimedesTrendDefinition
> = {
  availNew: {
    title: 'New patient trend',
    valueLabel: 'Private',
    ariaLabel: 'View new patient trend',
    secondaryValueLabel: 'TPA',
    secondaryFormatTooltipValue: formatCountTooltip,
    secondarySharesLeftAxis: true,
    hasSeries: (a) =>
      a.newPatientChannelMonthlySeries != null && a.newPatientChannelMonthlySeries.length > 0,
    description: (a) =>
      `Monthly new patients by booked payer channel for ${periodLabel(a)}: patients whose first-ever hearing test at the practice falls in that month, split by appointment-type mapping (unmapped counts as private); rolled up across ${practiceRollupLabel(a.practiceOrgCount)}. Solid line is private; dashed line is TPA. Lever value is the window total converted to a monthly rate.`,
    toChartData: (a) =>
      (a.newPatientChannelMonthlySeries ?? []).map((point) => ({
        xLabel: formatSnapshotMonthLabel(point.periodEnd),
        value: point.privateCount,
        secondaryValue: point.tpaCount,
      })),
  },
  repurchaseRate: {
    title: 'Repurchase opportunity trend',
    valueLabel: 'Repurchase opportunities',
    ariaLabel: 'View repurchase opportunity trend',
    hasSeries: (a) =>
      a.facts.repurchaseCohortMonthlySeries != null &&
      a.facts.repurchaseCohortMonthlySeries.length > 0,
    description: (a) =>
      `Monthly repurchase cohort opportunity counts for ${periodLabel(a)}: patients with a hearing test, a prior test at the practice, and a most recent prior HAID purchase at least four years before that month's test; rolled up across ${practiceRollupLabel(a.practiceOrgCount)}. The lever shows the window conversion rate (%), not the sum of these monthly counts.`,
    toChartData: (a) =>
      (a.facts.repurchaseCohortMonthlySeries ?? []).map((point) => ({
        xLabel: formatSnapshotMonthLabel(point.periodEnd),
        value: point.count,
      })),
  },
  availableHours: {
    title: 'Available hours trend',
    valueLabel: 'Available hours',
    ariaLabel: 'View available hours trend',
    secondaryValueLabel: 'Used hours',
    secondaryFormatTooltipValue: formatCountTooltip,
    secondarySharesLeftAxis: true,
    hasSeries: (a) =>
      a.hoursAvailableMonthlySeries != null && a.hoursAvailableMonthlySeries.length > 0,
    description: (a) =>
      a.usedProviderHoursMonthlySeries != null && a.usedProviderHoursMonthlySeries.length > 0
        ? `Monthly available and used provider hours for ${periodLabel(a)}: rolled up across all locations in ${practiceRollupLabel(a.practiceOrgCount)}. Solid line is available hours; dashed line is used hours from qualifying visits. Tooltip shows utilization for the hovered month. Lever value is the window available total converted to a monthly rate.`
        : `Monthly available provider hours for ${periodLabel(a)}: rolled up across all locations in ${practiceRollupLabel(a.practiceOrgCount)}. Lever value is the window total converted to a monthly rate.`,
    toChartData: (a) =>
      toProviderHoursTrendChartData(
        a.hoursAvailableMonthlySeries ?? [],
        a.usedProviderHoursMonthlySeries,
      ),
  },
  declineRate: {
    title: 'Active database decline trend',
    valueLabel: 'Patients fell out',
    ariaLabel: 'View decline rate trend',
    secondaryValueLabel: 'Decline rate',
    secondaryFormatTooltipValue: formatDeclineRateTooltip,
    hasSeries: (a) =>
      a.activeDatabaseDeclineMonthlySeries != null &&
      a.activeDatabaseDeclineMonthlySeries.length > 0,
    description: (a) =>
      `Monthly fell-out patients for ${periodLabel(a)}: patients who left the 18-month active set vs the prior month, divided by that prior month's active database; rolled up across ${practiceRollupLabel(a.practiceOrgCount)}. Dashed line shows the monthly decline rate.`,
    toChartData: (a) =>
      (a.activeDatabaseDeclineMonthlySeries ?? []).map((point) => ({
        xLabel: formatSnapshotMonthLabel(point.periodEnd),
        value: point.fellOutCount,
        secondaryValue: point.declineRatePercent,
      })),
  },
  activeDatabase: {
    title: 'Active database trend',
    valueLabel: 'Active patients',
    ariaLabel: 'View active database trend',
    secondaryValueLabel: 'Month change',
    hasSeries: (a) =>
      a.activeDatabaseMonthlySeries != null && a.activeDatabaseMonthlySeries.length > 0,
    description: (a) =>
      `Monthly snapshot for ${periodLabel(a)}: distinct patients with completed, arrived, or ready visits in the prior 18 months; rolled up across ${practiceRollupLabel(a.practiceOrgCount)}. Dashed line shows month-over-month change in patient count.`,
    toChartData: (a) => {
      const series = a.activeDatabaseMonthlySeries ?? []
      return series.map((point, index) => ({
        xLabel: formatSnapshotMonthLabel(point.periodEnd),
        value: point.count,
        secondaryValue: index === 0 ? null : point.count - series[index - 1]!.count,
      }))
    },
  },
  revenue: {
    title: 'Revenue trend',
    valueLabel: 'Revenue',
    ariaLabel: 'View revenue trend',
    hasSeries: (a) => a.revenueMonthlySeries != null && a.revenueMonthlySeries.length > 0,
    description: (a) =>
      `Monthly invoice revenue for ${periodLabel(a)}: sum of invoice totals by service date (issued_at), excluding draft and canceled invoices; rolled up across ${practiceRollupLabel(a.practiceOrgCount)}. Window total is the sum of these monthly values.`,
    toChartData: (a) =>
      (a.revenueMonthlySeries ?? []).map((point) => ({
        xLabel: formatSnapshotMonthLabel(point.periodEnd),
        value: point.revenue,
      })),
  },
}

export function getArchimedesTrendChart(
  key: ArchimedesTrendMetricKey,
  actuals: VcpPlannerActualsResponse,
): {
  title: string
  description: string
  data: TrendLineChartPoint[]
  valueLabel: string
  secondaryValueLabel?: string
  secondaryFormatTooltipValue?: (value: number) => string
  secondarySharesLeftAxis?: boolean
} | null {
  const def = ARCHIMEDES_TREND_DEFINITIONS[key]
  if (!def.hasSeries(actuals)) return null
  const data = def.toChartData(actuals)
  const hasSecondary = data.some((point) => point.secondaryValue != null)
  return {
    title: def.title,
    description: def.description(actuals),
    data,
    valueLabel: def.valueLabel,
    secondaryValueLabel: hasSecondary ? def.secondaryValueLabel : undefined,
    secondaryFormatTooltipValue: hasSecondary ? def.secondaryFormatTooltipValue : undefined,
    secondarySharesLeftAxis: hasSecondary ? def.secondarySharesLeftAxis : undefined,
  }
}
