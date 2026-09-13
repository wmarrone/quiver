/** One practice (or the effective org when it is itself a practice) in the IWMS scope. */
export type OpsScopePractice = {
  orgId: number
  orgSlug: string
  name: string
  /** `EHR_SYSTEMS` code when this practice is bound to an EHR instance; otherwise null. */
  ehrSystem: number | null
  /** Vendor practice / tenant id; null when unset. */
  ehrPracticeId: string | null
  /** True when this entry is the caller's effective org (not a downward portfolio practice). */
  isSelf: boolean
}

/** `GET /api/ops-scope/practices` — practices reachable for IWMS targeting. */
export type OpsScopePracticesResponse = {
  practices: OpsScopePractice[]
  /** Effective org id (network or practice). */
  selfOrgId: number
  selfOrgSlug: string
  selfName: string
  /**
   * True when the caller may author network-scoped rows: effective org is a Network,
   * or a Support Service with exactly one coverage Network.
   */
  canOwnNetworkScope: boolean
  /**
   * Count used for nav gating: practices in scope, or 1 when the effective org itself
   * is a practice / owns locations.
   */
  operationalScopeOrgCount: number
}
