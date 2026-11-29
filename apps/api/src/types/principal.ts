import type { RoleKey } from '@quiver/types'
import type { MergedOrgAdmission } from '../services/authz/mergedOrgAdmission'
import type { NonclinicalScope } from '../services/authz/resolveNonclinicalScope'
import type { AuthorizedFinancialTree } from '../services/vcp/vcpOrgRollupService'

/**
 * Request principal. Populated after session auth + impersonation layer.
 * `userId` / `orgId` / `roleKeys` reflect the **effective** identity (impersonated user when active).
 * `home*` always reflects the signed-in Passport user (actor).
 * `effective*` reflect `X-Org-Context` after org context middleware.
 * @see docs/identity-and-auth-architecture.md §4.1
 */
export type Principal = {
  /** Effective user (target when impersonating). */
  userId: number
  orgId: number
  orgSlug: string
  isAdmin: boolean
  /** Home org of effective user; see `roleKeys`. */
  isProvider: boolean
  /** Derived from effective user's org type + flags. */
  roleKeys: readonly RoleKey[]
  orgType: number
  /** True when the effective user's home org (`orgId`) is a practice group. */
  orgIsPracticeGroup: boolean
  effectiveOrgId: number
  effectiveOrgSlug: string
  effectiveOrgType: number
  /** True when `effectiveOrgId` is not the effective user's home org. */
  isCrossOrg: boolean
  /**
   * False when the effective org was reached via a path that includes a stakeholder edge;
   * PHI-bearing routes should return 403 (see `requirePhiAccess`).
   */
  canAccessPhi: boolean
  /**
   * True when this request switched into an org the financial tree reached
   * only through a stakeholder edge. Writes in that org stay read-only.
   * Absent on a home-org request and on a portfolio or holding switch.
   */
  stakeholderEntry?: boolean

  /** Signed-in Passport user (never swapped by impersonation). */
  homeUserId: number
  homeOrgId: number
  homeOrgSlug: string
  homeOrgType: number
  /** True when the signed-in user's home org (`homeOrgId`) is a practice group. */
  homeOrgIsPracticeGroup: boolean
  homeIsAdmin: boolean
  homeIsProvider: boolean
  homeRoleKeys: readonly RoleKey[]
  /** Non-null when the operator is viewing the product as another user. */
  actingAsUserId: number | null
  /**
   * Intra-org non-clinical row filter. Clinical/CDR routes must ignore this.
   * Set by principal/impersonation middleware. Operators stay unrestricted
   * under X-Org-Context; unit-scoped home grants are intersected with the target org.
   */
  nonclinicalScope: NonclinicalScope
  /**
   * How this request authenticated. Absent means a staff session.
   * Server-only: not copied into `GET /auth/session`.
   */
  authn?: PrincipalAuthn
  /**
   * Home financial tree for this request. Org context fills it on a switch.
   * An owner-practice write fills it on a miss. Server-only.
   */
  homeFinancialTree?: AuthorizedFinancialTree
  /**
   * Merged admission of the switched effective org. Absent until that
   * admission has been resolved. Server-only.
   */
  effectiveOrgAdmission?: { targetOrgId: number; admission: MergedOrgAdmission | null }
}

export type PrincipalAuthn =
  | { method: 'session' }
  | {
      method: 'assistant_bearer'
      grantId: number
      grantSlug: string
      oauthClientId: string
      via: 'direct' | 'mcp'
      /** Set on `POST /mcp` only. Anything but `true` means no writes. */
      writeAllowed?: boolean
    }
