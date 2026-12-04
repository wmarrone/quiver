import type { NonclinicalScopeKind } from '../nonclinicalScopes.js'

/** Effective signed-in user from `GET /auth/session` or `GET /api/me`. */
export type SessionPrincipal = {
  id: number
  slug: string
  email: string
  firstName: string
  lastName: string
  orgId: number
  /** Active home organization slug (membership-selected or default). */
  orgSlug: string
  /** Organization type code (see `ORG_TYPES` in `@quiver/types`). */
  orgType: number
  isAdmin: boolean
  /** Clinical provider (practice orgs only). */
  isProvider: boolean
  cognitoSub: string | null
  /**
   * When false, the session reached the effective org context via a stakeholder edge;
   * PHI-bearing API routes and UI should be hidden or return 403.
   */
  canAccessPhi: boolean
  /**
   * True when PHI was elevated above the graph: impersonation break-glass, or a
   * non-impersonating operator using the platform cross-org grant.
   */
  phiElevated?: boolean

  /**
   * Signed-in Passport user (actor); stable while impersonating. When not impersonating,
   * equals the effective user fields above (`homeUserId === id`, etc.).
   */
  homeUserId: number
  homeOrgId: number
  homeOrgType: number
  homeIsAdmin: boolean
  /**
   * When true, the user has multiple active org memberships and must pick an active org
   * (`POST /api/me/active-org`) before using the product.
   */
  needsOrgSelection?: boolean
  /**
   * Count of orgs in the operational (IWMS) scope for the effective org: the effective
   * org itself when it is a practice (or otherwise owns locations) plus reachable
   * portfolio practices under a network. Zero means the operational feature set should
   * be hidden (e.g. a Network with no practices in portfolio).
   */
  operationalScopeOrgCount?: number
  /**
   * When true, the effective org is a Network flagged as a practice group (one legal
   * practice across multiple EHR practice orgs). Used to show a self practice profile.
   */
  isPracticeGroup?: boolean
  /**
   * Resolved non-clinical row-filter kind for the effective identity.
   * `unrestricted` = operator, cross-org, non-practice home, or practice-wide grant.
   * Omitted on older payloads; treat as unrestricted.
   */
  nonclinicalScopeKind?: NonclinicalScopeKind
  /** Operating-unit slugs when `nonclinicalScopeKind` is `units`; otherwise empty. */
  operatingUnitSlugs?: string[]
}

/** When the signed-in operator is impersonating a customer user; otherwise null on the response. */
export type SessionImpersonation = {
  actorUserId: number
  actorEmail: string
  actingAsUserId: number
  actingAsEmail: string
}

/** Wire shape for `GET /auth/session` and `GET /api/me`. */
export type SessionResponse = {
  principal: SessionPrincipal
  impersonation: SessionImpersonation | null
  /** Platform-wide Arrow Care visit workspace & Care presenter screens rollout flag (QVR-268). */
  careVisitWorkspaceEnabled?: boolean
  /** Platform-wide Arrow Care patient intake view rollout flag (QVR-45 / QVR-221). */
  patientIntakeViewEnabled?: boolean
}

/** The signed-in user's chosen organization is no longer a live membership. */
export const ACTIVE_ORG_UNAVAILABLE = '/problems/active-org-unavailable' as const

/**
 * The caller can read the organization through the network, and has no
 * membership that lets them act as it.
 */
export const ORG_NOT_MEMBER_READ_ONLY = '/problems/org-not-member-read-only' as const
