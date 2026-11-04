import type { MarketingGuestGrantMap } from '../services/guest/guestSession'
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
    /** Marketing CSV guest grant. Visit routes reject this purpose. */
    guestPurpose?: 'workflow' | 'marketing_support_list'
    /** Up to 16 marketing grants, keyed by grant slug. No single-slot fallback. */
    marketingGrants?: MarketingGuestGrantMap
  }
}
