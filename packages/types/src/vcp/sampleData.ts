import { emptyVcpCalculatorMetrics } from './helpers.js'
import type { VcpCalculatorMetrics, VcpMetricField } from './metrics.js'

/** Equilibrium-required fields and their realistic monthly sample actual values. */
export const VCP_EQUILIBRIUM_SAMPLE_ACTUALS = {
  availableNewPatientCount: 22,
  hoursAvailable: 140,
  minutesSpentNewHelped: 105,
  minutesSpentNewNotHelped: 45,
  minutesSpentExisting: 45,
  closeRate: 38,
  activeDatabaseDeclineRate: 3,
  averageTransactionPrice: 4200,
  repurchaseRate: 5,
} as const satisfies Partial<Record<VcpMetricField, number>>

const EQUILIBRIUM_SAMPLE_FIELDS = Object.keys(
  VCP_EQUILIBRIUM_SAMPLE_ACTUALS,
) as (keyof typeof VCP_EQUILIBRIUM_SAMPLE_ACTUALS)[]

/**
 * Returns a fresh metrics object with only equilibrium sample actuals set.
 */
export function vcpEquilibriumSampleMetrics(): VcpCalculatorMetrics {
  return applyVcpEquilibriumSampleActuals(emptyVcpCalculatorMetrics())
}

/**
 * Merges equilibrium sample actuals into existing metrics, preserving goals
 * and leaving potential values for the caller to derive.
 */
export function applyVcpEquilibriumSampleActuals(
  metrics: VcpCalculatorMetrics,
): VcpCalculatorMetrics {
  const next = { ...metrics }

  for (const field of EQUILIBRIUM_SAMPLE_FIELDS) {
    next[field] = {
      ...next[field],
      actual: VCP_EQUILIBRIUM_SAMPLE_ACTUALS[field],
    }
  }

  return next
}
