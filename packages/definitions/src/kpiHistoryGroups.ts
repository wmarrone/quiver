/**
 * Read-time groups for the monthly KPI history table.
 * Class and pooling kind are the contract the evaluator and the page share.
 */

export type KpiHistoryDomain =
  | 'demand'
  | 'capacity'
  | 'conversion'
  | 'retention'
  | 'revenue'
  | 'cash'
  | 'queue'
  | 'levers'

export type KpiHistoryClass = 'leading' | 'lagging'

export type KpiPoolingKind = 'sum' | 'ratio' | 'residual' | 'liveQueue' | 'practiceDistinct'

export type KpiHistoryGroup = {
  id: string
  domain: KpiHistoryDomain
  kpiClass: KpiHistoryClass
  /** true when a rise is a worse result. */
  lowerIsBetter: boolean
  poolingRule: { kind: KpiPoolingKind; notes: string }
}

const SUM = 'Sum of the stored month counts.'
const RATIO = 'Recomputed from the pooled counts. Never an average of rates.'
const RESIDUAL = 'Re-solved on the pooled inputs. Never an average of rates.'
const LIVE = 'Live queue for an open month. A completed month has no stored value.'
const DISTINCT = 'Distinct patients at a practice. Sum of those practice counts above a practice.'

function group(
  id: string,
  domain: KpiHistoryDomain,
  kpiClass: KpiHistoryClass,
  lowerIsBetter: boolean,
  kind: KpiPoolingKind,
  notes: string,
): KpiHistoryGroup {
  return { id, domain, kpiClass, lowerIsBetter, poolingRule: { kind, notes } }
}

/**
 * Catalog KPIs the history page deliberately leaves out, with the reason. The coverage test
 * requires every other catalog KPI to be grouped, so an id cannot go missing quietly.
 */
export const KPI_HISTORY_OMITTED: Readonly<Record<string, string>> = {
  'vcp.revenue-dollars':
    'Revenue rounded to whole dollars. The history table shows it as Revenue, so a second card repeats it.',
}

/**
 * Every catalog KPI except those in KPI_HISTORY_OMITTED, in catalog order. A missing or extra
 * id fails the coverage test.
 */
export const KPI_HISTORY_GROUPS: readonly KpiHistoryGroup[] = [
  group('vcp.revenue-cents', 'revenue', 'lagging', false, 'sum', SUM),
  group('vcp.ha-units', 'revenue', 'lagging', false, 'sum', SUM),
  group('vcp.tpa-units', 'revenue', 'lagging', false, 'sum', SUM),
  group('vcp.tpa-unit-percent', 'conversion', 'leading', false, 'ratio', RATIO),
  group('vcp.atp', 'revenue', 'lagging', false, 'ratio', RATIO),
  group('vcp.private-atp', 'revenue', 'lagging', false, 'ratio', RATIO),
  group('vcp.tpa-fit-fee', 'revenue', 'leading', false, 'ratio', RATIO),
  group('vcp.tpa-add-on', 'revenue', 'leading', false, 'ratio', RATIO),
  group('vcp.active-database', 'retention', 'leading', false, 'practiceDistinct', DISTINCT),
  group('vcp.decline-rate', 'retention', 'leading', true, 'ratio', RATIO),
  group('vcp.hours-available', 'capacity', 'leading', false, 'sum', SUM),
  group('vcp.used-provider-hours', 'capacity', 'leading', false, 'sum', SUM),
  group('vcp.utilization', 'capacity', 'leading', false, 'ratio', RATIO),
  group('vcp.revenue-per-hour', 'revenue', 'lagging', false, 'ratio', RATIO),
  group('vcp.patient-opp-scheduled', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.patient-opportunity', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.show-rate', 'conversion', 'leading', false, 'ratio', RATIO),
  group('vcp.patient-opp-kept', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.test-appt-scheduled', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.test-appt-kept', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.test-appt-no-show', 'demand', 'leading', true, 'sum', SUM),
  group('vcp.test-appt-canceled', 'demand', 'leading', true, 'sum', SUM),
  group('vcp.opportunistic-opps', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.opportunistic-closed', 'conversion', 'leading', false, 'sum', SUM),
  group('vcp.opportunistic-share', 'conversion', 'leading', false, 'ratio', RATIO),
  group('vcp.close-rate', 'conversion', 'lagging', false, 'ratio', RATIO),
  group('vcp.new-patients', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.new-patient-tpa', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.new-patient-private', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.new-patient-channel-series', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.booked-tpa-sold-private', 'conversion', 'leading', false, 'sum', SUM),
  group('vcp.booked-private-sold-tpa', 'conversion', 'leading', false, 'sum', SUM),
  group('vcp.tpa-fit-rate', 'conversion', 'leading', false, 'ratio', RATIO),
  group('vcp.repurchase-opportunity', 'retention', 'leading', false, 'sum', SUM),
  group('vcp.repurchase-rate', 'retention', 'lagging', false, 'ratio', RATIO),
  group('vcp.repurchase-rate-monthly', 'retention', 'leading', false, 'ratio', RATIO),
  group('vcp.tested-not-sold-count', 'conversion', 'leading', true, 'sum', SUM),
  group('vcp.avail-new', 'capacity', 'leading', false, 'sum', SUM),
  group('vcp.tpa-new', 'demand', 'leading', false, 'sum', SUM),
  group('vcp.minutes-existing', 'levers', 'leading', true, 'ratio', RATIO),
  group('vcp.existing-patients-seen', 'retention', 'leading', false, 'sum', SUM),
  group('vcp.existing-seen-rate', 'retention', 'leading', false, 'residual', RESIDUAL),
  group('vcp.minutes-new-helped', 'levers', 'leading', true, 'ratio', RATIO),
  group('vcp.minutes-new-not-helped', 'levers', 'leading', true, 'ratio', RATIO),
  group('vcp.minutes-tpa-helped', 'levers', 'leading', true, 'ratio', RATIO),
  group('financial.invoiced', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.delivered', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.delivered-unverified', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.collected', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.adjustments', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.draft-payments', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.refunds', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.net-delivered', 'cash', 'lagging', false, 'sum', SUM),
  group('financial.upcoming-opportunity-visits', 'queue', 'lagging', false, 'liveQueue', LIVE),
  group('financial.upcoming-invoiced', 'queue', 'lagging', false, 'liveQueue', LIVE),
  group('financial.billing-queue', 'queue', 'lagging', false, 'liveQueue', LIVE),
]

const byId = new Map(KPI_HISTORY_GROUPS.map((row) => [row.id, row]))

export function kpiHistoryGroup(id: string): KpiHistoryGroup | undefined {
  return byId.get(id)
}
