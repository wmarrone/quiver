import type { VcpActualsHorizon } from '../vcp/metrics.js'

export type VcpPlannerActualsQuery = {
  horizon: VcpActualsHorizon
}

export type VcpPlannerActualsResponse = {
  horizon: VcpActualsHorizon
  /** ISO-8601 when metrics were computed. */
  computedAt: string
  /** Inclusive period start (YYYY-MM-DD, UTC). */
  periodStart: string
  /** Inclusive period end (YYYY-MM-DD, UTC). */
  periodEnd: string
  practiceOrgCount: number
  practiceOrgSlugs: readonly string[]
  /** Total revenue in cents for the selected window. */
  revenueCents: number
  /** Whole USD per VCP metric convention; null when no practice orgs in rollup. */
  revenueActual: number | null
}
