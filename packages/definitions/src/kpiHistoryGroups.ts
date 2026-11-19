/**
 * Read-time groups for the monthly KPI history table.
 * Class and pooling kind are the contract the evaluator and the page share.
 */

import type { KpiDirection, KpiHistoryClass, KpiHistoryDomain, KpiPoolingKind } from '@quiver/types'

export type { KpiDirection, KpiHistoryClass, KpiHistoryDomain, KpiPoolingKind }

export type KpiHistoryGroup = {
  id: string
  domain: KpiHistoryDomain
  kpiClass: KpiHistoryClass
  direction: KpiDirection
  /** true when a rise is a worse result. Derived from direction. */
  lowerIsBetter: boolean
  poolingRule: { kind: KpiPoolingKind; notes: string }
}

const SUM = 'Sum of the stored month counts.'
const RATIO = 'Recomputed from the pooled counts. Never an average of rates.'
const LIVE = 'Live queue for an open month. A completed month has no stored value.'
const DISTINCT = 'Distinct patients at a practice. Sum of those practice counts above a practice.'

function group(
  id: string,
  domain: KpiHistoryDomain,
  kpiClass: KpiHistoryClass,
  direction: KpiDirection,
  kind: KpiPoolingKind,
  notes: string,
): KpiHistoryGroup {
  return {
    id,
    domain,
    kpiClass,
    direction,
    lowerIsBetter: direction === 'lowerIsBetter',
    poolingRule: { kind, notes },
  }
}

/**
 * Catalog KPIs the history page deliberately leaves out, with the reason. The coverage test
 * requires every other catalog KPI to be grouped, so an id cannot go missing quietly.
 */
export const KPI_HISTORY_OMITTED: Readonly<Record<string, string>> = {}

/**
 * Every catalog KPI except those in KPI_HISTORY_OMITTED, in catalog order. A missing or extra
 * id fails the coverage test.
 */
export const KPI_HISTORY_GROUPS: readonly KpiHistoryGroup[] = [
  group('vcp.revenue-cents', 'revenue', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('vcp.ha-units', 'revenue', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('vcp.tpa-units', 'revenue', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('vcp.tpa-unit-percent', 'conversion', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.atp', 'revenue', 'lagging', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.private-atp', 'revenue', 'lagging', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.tpa-fit-fee', 'revenue', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.tpa-add-on', 'revenue', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group(
    'vcp.active-database',
    'retention',
    'leading',
    'higherIsBetter',
    'practiceDistinct',
    DISTINCT,
  ),
  group('vcp.decline-rate', 'retention', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('vcp.hours-available', 'capacity', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.used-provider-hours', 'capacity', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.utilization', 'capacity', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.revenue-per-hour', 'revenue', 'lagging', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.patient-opp-scheduled', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.patient-opportunity', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.show-rate', 'conversion', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.patient-opp-kept', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.test-appt-scheduled', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.test-appt-kept', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.test-appt-no-show', 'demand', 'leading', 'lowerIsBetter', 'sum', SUM),
  group('vcp.test-appt-canceled', 'demand', 'leading', 'lowerIsBetter', 'sum', SUM),
  group('vcp.test-appt-no-show-rate', 'demand', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('vcp.test-appt-cancel-rate', 'demand', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('vcp.opportunistic-opps', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.opportunistic-closed', 'conversion', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.opportunistic-close-rate', 'conversion', 'lagging', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.opportunistic-share', 'conversion', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.close-rate', 'conversion', 'lagging', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.new-patients', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.new-patient-tpa', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.new-patient-private', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.booked-tpa-sold-private', 'conversion', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.booked-private-sold-tpa', 'conversion', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.tpa-fit-rate', 'conversion', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.repurchase-opportunity', 'retention', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.repurchase-rate', 'retention', 'lagging', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.repurchase-rate-monthly', 'retention', 'leading', 'higherIsBetter', 'ratio', RATIO),
  group('vcp.tested-not-sold-count', 'conversion', 'leading', 'lowerIsBetter', 'sum', SUM),
  group('vcp.avail-new', 'capacity', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.tpa-new', 'demand', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.minutes-existing', 'levers', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('vcp.existing-patients-seen', 'retention', 'leading', 'higherIsBetter', 'sum', SUM),
  group('vcp.existing-seen-rate', 'retention', 'leading', 'neutral', 'ratio', RATIO),
  group('vcp.minutes-new-helped', 'levers', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('vcp.minutes-new-not-helped', 'levers', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('vcp.minutes-tpa-helped', 'levers', 'leading', 'lowerIsBetter', 'ratio', RATIO),
  group('financial.invoiced', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.delivered', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.delivered-unverified', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.collected', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.adjustments', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.draft-payments', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.refunds', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.net-delivered', 'cash', 'lagging', 'higherIsBetter', 'sum', SUM),
  group('financial.upcoming-opportunity-visits', 'queue', 'lagging', 'neutral', 'liveQueue', LIVE),
  group('financial.upcoming-invoiced', 'queue', 'lagging', 'neutral', 'liveQueue', LIVE),
  group('financial.billing-queue', 'queue', 'lagging', 'neutral', 'liveQueue', LIVE),
]

const byId = new Map(KPI_HISTORY_GROUPS.map((row) => [row.id, row]))

export function kpiHistoryGroup(id: string): KpiHistoryGroup | undefined {
  return byId.get(id)
}
