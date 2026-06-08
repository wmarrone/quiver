/**
 * VCP Calculator metric types.
 *
 * Value conventions:
 * - All values are raw numbers; formatting is display-only via VCP_METRIC_DEFINITIONS.
 * - `percentage` fields are stored as 0–100 (e.g. closeRate 42.5 → 42.5%).
 * - `time` fields are stored as minutes (matches minutesSpent* field names).
 * - `currency` fields are stored as whole USD (not cents).
 */

import type { VcpPlannerFacts } from './facts.js'

/** Trailing-month window for actuals (extensible registry). */
export const VCP_ACTUALS_HORIZONS = ['T3', 'T12'] as const
export type VcpActualsHorizon = (typeof VCP_ACTUALS_HORIZONS)[number]

export const VCP_METRIC_FIELDS = [
  'revenue',
  'availableNewPatientCount',
  'closeRate',
  'averageTransactionPrice',
  'repurchaseRate',
  'hoursAvailable',
  'minutesSpentExisting',
  'minutesSpentNewHelped',
  'minutesSpentNewNotHelped',
  'activeDatabaseCount',
  'activeDatabaseDeclineRate',
  'patientOppScheduledCount',
  'patientOpportunityCount',
  'patientOppCompletedRate',
  'patientTestedNotSoldCount',
  'averageTechLevel',
  'totalUnitCount',
  'tpaUnitCount',
  'tpaUnitPercent',
  'revenuePerHour',
] as const
export type VcpMetricField = (typeof VCP_METRIC_FIELDS)[number]

export type VcpMetricFormat = 'currency' | 'number' | 'percentage' | 'time'

export type VcpMetricTriple = {
  actual: number | null
  projected: number | null
  goal: number | null
}

/** One horizon's worth of card data — the primary DTO unit. */
export type VcpCalculatorMetrics = Record<VcpMetricField, VcpMetricTriple>

/** Snapshot suitable for API responses and future DB JSON storage. */
export type VcpCalculatorSnapshot = {
  actualsHorizon: VcpActualsHorizon
  /** ISO-8601 when metrics were computed or captured. */
  computedAt: string
  metrics: VcpCalculatorMetrics
  facts?: VcpPlannerFacts
  /** Bump when field set or semantics change (future migrations). */
  schemaVersion: 2
}

/** Multiple horizon instances keyed by actuals window. */
export type VcpCalculatorHorizonSet = Partial<Record<VcpActualsHorizon, VcpCalculatorMetrics>>
