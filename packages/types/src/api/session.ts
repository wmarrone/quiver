/** Logged-in user from `GET /auth/session` (`principal` object). */
export type SessionPrincipal = {
  id: number
  slug: string
  email: string
  firstName: string
  lastName: string
  orgId: number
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
}
