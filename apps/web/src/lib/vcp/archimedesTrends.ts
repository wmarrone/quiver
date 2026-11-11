import type { TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import { definitionById } from '@quiver/definitions'
import { toProviderHoursTrendChartData } from '@/lib/archimedes/providerHoursTrendData'
import type { ArchimedesLeverKey, VcpPlannerActualsResponse } from '@quiver/types'
import { formatMonthYear, formatPercent, formatUsdFromCents } from '@/lib/format'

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
  description: (actuals: VcpPlannerActualsResponse, copy?: ArchimedesTrendCopy) => string
  toChartData: (actuals: VcpPlannerActualsResponse) => TrendLineChartPoint[]
}

/** Plan Details omits lever-rate sentences. Calculator keeps them. */
export type ArchimedesTrendSurface = 'calculator' | 'planDetails'

export type ArchimedesTrendCopy = {
  surface?: ArchimedesTrendSurface
  /** Clinic or unit name when actuals are not the practice rollup. */
  scopeLabel?: string
}

function formatSnapshotMonthLabel(periodEnd: string): string {
  return formatMonthYear(periodEnd)
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

function periodLabel(actuals: VcpPlannerActualsResponse): string {
  return `${actuals.periodStart} through ${actuals.periodEnd} (${actuals.horizon})`
}

function audienceClause(actuals: VcpPlannerActualsResponse, copy?: ArchimedesTrendCopy): string {
  const scope = actuals.scope
  if (scope?.kind === 'location' && scope.locationId === 0) {
    return 'scoped to the Unattributed bucket'
  }
  if (scope?.kind === 'location' || scope?.kind === 'operating_unit' || scope?.kind === 'tag') {
    const label = copy?.scopeLabel?.trim()
    if (label != null && label.length > 0) return `scoped to ${label}`
    if (scope.kind === 'operating_unit') return 'scoped to this operating unit'
    if (scope.kind === 'tag') return 'scoped to this tag'
    return 'scoped to this clinic'
  }
  return `rolled up across ${practiceRollupLabel(actuals.practiceOrgCount)}`
}

function hoursAudienceClause(
  actuals: VcpPlannerActualsResponse,
  copy?: ArchimedesTrendCopy,
): string {
  const scope = actuals.scope
  if (scope?.kind === 'practice' || scope == null) {
    return `rolled up across all locations in ${practiceRollupLabel(actuals.practiceOrgCount)}`
  }
  return audienceClause(actuals, copy)
}

function leverSuffix(copy: ArchimedesTrendCopy | undefined, sentence: string): string {
  if (copy?.surface === 'planDetails') return ''
  return sentence
}

function planDetailsSuffix(copy?: ArchimedesTrendCopy): string {
  if (copy?.surface !== 'planDetails') return ''
  return " This is the practice trailing 12 from live actuals, not this plan's sites and not the projection."
}

function withScope(definition: string, period: string, audience: string): string {
  return `For ${period}, ${audience}: ${definition.trim()}`
}

function formatDeclineRateTooltip(value: number): string {
  return formatPercent(value, { maximumFractionDigits: 20 })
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
    description: (a, copy) =>
      `${withScope(definitionById('vcp.new-patients').plainLanguage, periodLabel(a), audienceClause(a, copy))} Solid line is private; dashed line is TPA.${leverSuffix(copy, ' Lever value is the window total converted to a monthly rate.')}${planDetailsSuffix(copy)}`,
    toChartData: (a) =>
      (a.newPatientChannelMonthlySeries ?? []).map((point) => ({
        xLabel: formatSnapshotMonthLabel(point.periodEnd),
        value: point.privateCount,
        secondaryValue: point.tpaCount,
      })),
  },
  repurchaseRate: {
    title: 'Repurchase opportunity trend',
    valueLabel: definitionById('vcp.repurchase-opportunity').label,
    ariaLabel: 'View repurchase opportunity trend',
    hasSeries: (a) =>
      a.facts?.repurchaseCohortMonthlySeries != null &&
      a.facts.repurchaseCohortMonthlySeries.length > 0,
    description: (a, copy) =>
      `${withScope(definitionById('vcp.repurchase-opportunity').plainLanguage, periodLabel(a), audienceClause(a, copy))}${leverSuffix(copy, ' The lever is a monthly rate: the window repurchase rate (%) divided by the months in the window, not the sum of these monthly counts.')}${planDetailsSuffix(copy)}`,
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
    description: (a, copy) => {
      const period = periodLabel(a)
      const audience = hoursAudienceClause(a, copy)
      const suffix = `${leverSuffix(copy, ' Lever value is the window available total converted to a monthly rate.')}${planDetailsSuffix(copy)}`
      if (a.usedProviderHoursMonthlySeries != null && a.usedProviderHoursMonthlySeries.length > 0) {
        return `For ${period}, ${audience}: Monthly available and used provider hours. Solid line is available hours; dashed line is used hours from qualifying visits. Tooltip shows utilization for the hovered month.${suffix}`
      }
      return `For ${period}, ${audience}: Monthly available provider hours.${suffix}`
    },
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
    description: (a, copy) =>
      `${withScope(definitionById('vcp.decline-rate').plainLanguage, periodLabel(a), audienceClause(a, copy))} Dashed line shows the monthly decline rate.${planDetailsSuffix(copy)}`,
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
    description: (a, copy) =>
      `${withScope(definitionById('datapoint.active-database-patient').plainLanguage, periodLabel(a), audienceClause(a, copy))} Dashed line shows month-over-month change in patient count.${planDetailsSuffix(copy)}`,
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
    description: (a, copy) => {
      const months = (a.revenueMonthlySeries ?? [])
        .map((point) => {
          const buckets = point.adjustmentBuckets
          if (buckets == null) return null
          return `${point.periodStart} concession ${formatUsdFromCents(buckets.price_concession)}, write-off ${formatUsdFromCents(buckets.write_off)}, negotiated ${formatUsdFromCents(buckets.negotiated_rate)}, other ${formatUsdFromCents(buckets.other)}`
        })
        .filter((line): line is string => line != null)
        .join('; ')
      const suffix = months.length > 0 ? ` Monthly adjustment buckets: ${months}.` : ''
      return `${withScope(definitionById('vcp.revenue-cents').plainLanguage, periodLabel(a), audienceClause(a, copy))} Window total is the sum of these monthly values.${suffix}${planDetailsSuffix(copy)}`
    },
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
  copy?: ArchimedesTrendCopy,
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
    description: def.description(actuals, copy),
    data,
    valueLabel: def.valueLabel,
    secondaryValueLabel: hasSecondary ? def.secondaryValueLabel : undefined,
    secondaryFormatTooltipValue: hasSecondary ? def.secondaryFormatTooltipValue : undefined,
    secondarySharesLeftAxis: hasSecondary ? def.secondarySharesLeftAxis : undefined,
  }
}
