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
  /** Sum of HAID line-item quantities (whole units); null when no practice orgs in rollup. */
  totalUnitCountActual: number | null
  /** HAID units on managed-care invoices/payments (whole units); null when no practice orgs. */
  tpaUnitCountActual: number | null
  /** 0–100; null when no practice orgs or totalUnitCount is 0. */
  tpaUnitPercentActual: number | null
}
