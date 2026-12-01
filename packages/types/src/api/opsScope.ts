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

/** An active vendor the record's owner may be assigned. Slug and name only. */
export type AssignableVendor = { slug: string; name: string }

/** An active contact the record's owner may be assigned. No email, phone, or notes. */
export type AssignableContact = { slug: string; displayName: string; title: string | null }

/**
 * `GET /api/ops-scope/assignable-master-data` and `GET /api/org-profile/assignable-contacts`:
 * the owner's master-data scope, for pickers. Requires write access to the owner.
 */
export type AssignableMasterDataResponse = {
  ownerOrgSlug: string
  ownerName: string
  vendors: AssignableVendor[]
  contacts: AssignableContact[]
  /** True when a vendor or contact created on the effective org would be assignable to this owner. */
  canCreateInline: boolean
}

/** `GET /api/ops-scope/assignable-master-data` query. Send at most one of the two. */
export type AssignableMasterDataQuery = { ownerPracticeSlug?: string; networkWide?: true }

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
