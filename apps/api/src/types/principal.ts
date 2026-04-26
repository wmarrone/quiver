/**
 * Request principal (Plan 05). Populated after session auth; `effective*` reflect `X-Org-Context`.
 */
export type Principal = {
  userId: number
  orgId: number
  orgSlug: string
  isAdmin: boolean
  orgType: number
  effectiveOrgId: number
  effectiveOrgSlug: string
  effectiveOrgType: number
  /** True when `effectiveOrgId` is not the user's home org. */
  isCrossOrg: boolean
}
