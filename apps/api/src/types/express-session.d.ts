import 'express-session'

declare module 'express-session' {
  interface SessionData {
    /** Cognito-issued refresh token (see docs/identity-and-auth-architecture.md §5.4, §5.5). */
    cognitoRefreshToken?: string
    /** `cognito:username` for `REFRESH_TOKEN_AUTH` with confidential clients. */
    cognitoUsername?: string
    /** Active org membership for multi-org users (see docs/identity-and-auth-architecture.md §4). */
    activeOrgId?: number
    /** Platform operator impersonation target user id. */
    actingAsUserId?: number
    /** Guest workflow session (INFRA-40). */
    guestGrantId?: number
    workflowAssignmentId?: number
    ownerOrgId?: number
    verifiedAt?: string
    kiosk?: boolean
    /** One-deal Apex seller session (FEAT-36). Not a guest workflow grant. */
    acqInviteId?: number
    acqDealId?: number
  }
}
