import { z } from 'zod'

/** Operator-facing connection status. Written only by `applyNoahEsTransition`. */
export const NOAH_ES_OPERATOR_STATUSES = [
  'not_started',
  'link_issued',
  'pending_approval',
  'connected_full',
  'connected_partial',
  'denied',
  'expired',
  'revoked',
] as const
export type NoahEsOperatorStatus = (typeof NOAH_ES_OPERATOR_STATUSES)[number]

/** Authorization-request token state. Written only by `applyNoahEsTransition`. */
export const NOAH_ES_TOKEN_STATES = [
  'issued',
  'opened',
  'pending_himsa',
  'connected_full',
  'connected_partial',
  'denied',
  'expired',
  'revoked',
  'superseded',
] as const
export type NoahEsTokenState = (typeof NOAH_ES_TOKEN_STATES)[number]

/**
 * Closed source list. This increment inserts `quiver_operator` only.
 * `care_signup` is a legal stored value and has no writer yet.
 */
export const NOAH_ES_SOURCES = ['quiver_operator', 'care_signup'] as const
export type NoahEsSource = (typeof NOAH_ES_SOURCES)[number]

export const NOAH_ES_GRANT_ITEM_STATUSES = ['Granted', 'Denied', 'PendingApproval'] as const
export type NoahEsGrantItemStatus = (typeof NOAH_ES_GRANT_ITEM_STATUSES)[number]

export const NOAH_ES_LAST_FAILURES = ['client_credentials_rejected'] as const
export type NoahEsLastFailure = (typeof NOAH_ES_LAST_FAILURES)[number]

export type NoahEsGrantSummary = {
  granted: string[]
  denied: string[]
  pending: string[]
}

/** Operator status DTO. No ciphertext. No clinical payload. */
export type NoahEsConnectionResponse = {
  practiceSlug: string
  operatorStatus: NoahEsOperatorStatus
  source: NoahEsSource | null
  linkIssuedAt: string | null
  linkExpiresAt: string | null
  tenantId: string | null
  apiBaseUrl: string | null
  appConnectionId: string | null
  grantSummary: NoahEsGrantSummary
  /** Set when the system token was rejected. Cleared once approval is pending. Not an operator status. */
  lastFailure: NoahEsLastFailure | null
}

/** Returned once from mint. Later GETs do not include `url`. */
export type NoahEsMintResponse = {
  url: string
  expiresAt: string
}

/** Minimized public landing. No tenant, grant, client id, or operator identity. */
export type NoahEsPublicLandingResponse = {
  practiceName: string
  continueNonce: string
  alreadyInProgress: boolean
}

/** Continue body. Extra fields such as portalUrl or tenantId are ignored. */
export const noahEsContinueBodySchema = z
  .object({
    nonce: z.string().min(1).max(128),
  })
  .strip()
