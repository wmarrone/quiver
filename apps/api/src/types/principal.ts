import type { RoleKey } from '@quiver/types'

/**
 * Request principal. Populated after session auth; `effective*` reflect `X-Org-Context`.
 * @see docs/identity-and-auth-architecture.md §4.1
 */
export type Principal = {
  userId: number
  orgId: number
  orgSlug: string
  isAdmin: boolean
  /** Home org only; see `roleKeys` (derived from home org type + flags). */
  isProvider: boolean
  /** Derived from home org type + `isAdmin` / `isProvider`; used with `effectiveOrgType` for feature access. */
  roleKeys: readonly RoleKey[]
  orgType: number
  effectiveOrgId: number
  effectiveOrgSlug: string
  effectiveOrgType: number
  /** True when `effectiveOrgId` is not the user's home org. */
  isCrossOrg: boolean
  /**
   * False when the effective org was reached via a path that includes a stakeholder edge;
   * PHI-bearing routes should return 403 (see `requirePhiAccess`).
   */
  canAccessPhi: boolean
}
