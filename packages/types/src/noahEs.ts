import { z } from 'zod'

/** Operator-facing connection status. Written only by `applyNoahEsTransition`. */
export const NOAH_ES_OPERATOR_STATUSES = [
  'not_started',
  'pending_approval',
  'connected_full',
  'connected_partial',
  'denied',
  'revoked',
] as const
export type NoahEsOperatorStatus = (typeof NOAH_ES_OPERATOR_STATUSES)[number]

/**
 * Authorization-request state after HIMSA has accepted the post.
 * Null means the row was saved so a retry can reuse the idempotency key.
 * There is no approval-link token.
 */
export const NOAH_ES_TOKEN_STATES = [
  'pending_himsa',
  'connected_full',
  'connected_partial',
  'denied',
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
  /** Requested names absent from the latest HIMSA snapshot. Computed on read. */
  missing: string[]
}

export const NOAH_ES_READ_LISTS = ['ok', 'empty', 'failed'] as const
export type NoahEsReadList = (typeof NOAH_ES_READ_LISTS)[number]

export const NOAH_ES_READ_DETAILS = ['ok', 'skipped', 'failed'] as const
export type NoahEsReadDetail = (typeof NOAH_ES_READ_DETAILS)[number]

/** Last patient-list and chart check. No patient id, name, or birth date. */
export type NoahEsReadProbe = {
  checkedAt: string
  list: NoahEsReadList
  detail: NoahEsReadDetail
}

/** Operator status DTO. No ciphertext. No clinical payload. */
export type NoahEsConnectionResponse = {
  practiceSlug: string
  operatorStatus: NoahEsOperatorStatus
  source: NoahEsSource | null
  tenantId: string | null
  /**
   * In-flight claim when HIMSA has not accepted a tenant yet.
   * The page shows this so the operator can submit the same ID again.
   */
  claimedTenantId: string | null
  apiBaseUrl: string | null
  appConnectionId: string | null
  /** Allowlisted Noah portal URL after a successful post. Null until then. */
  portalUrl: string | null
  grantSummary: NoahEsGrantSummary
  /** Set when the system token was rejected. Cleared once approval is pending. Not an operator status. */
  lastFailure: NoahEsLastFailure | null
  /** Null until a connected refresh has run the patient read, and after the practice leaves connected. */
  readProbe: NoahEsReadProbe | null
  /**
   * True when a wider AppConnection is waiting in the Noah portal and a grant is already saved.
   * Operator status stays on the saved grant until Refresh grant reads the new one.
   */
  grantUpdatePending: boolean
  /**
   * Latest NOAH ES backfill for this practice. Counts only — no patient name or id.
   * Null when this practice has never been harvested.
   */
  latestHarvest: NoahEsHarvestRunSummary | null
  /**
   * Change-notice registration and backlog. Counts and timestamps only.
   * Zero pending is not a health signal.
   */
  eventIngest: NoahEsEventIngestSummary
}

export type NoahEsSubscriptionState = 'active' | 'not_registered' | 'failed' | 'missing'

export type NoahEsEventIngestSummary = {
  subscriptionState: NoahEsSubscriptionState
  lastEventReceivedAt: string | null
  pendingCount: number
  oldestPendingAgeSeconds: number | null
}

/** Why a harvest finished `failed`. Absent on a run that completed or is still going. */
export type NoahEsHarvestStopReason =
  | 'not_connected'
  | 'credentials_rejected'
  | 'list_failed'
  | 'failure_cap'

/** Operator harvest card. Statuses match `cdr_ingestion_run`. */
export type NoahEsHarvestRunSummary = {
  status: 'running' | 'succeeded' | 'partial' | 'failed' | 'interrupted'
  patientsSeen: number
  patientsFailed: number
  actionsCaptured: number
  measuresWritten: number
  /** The action capture is stored and the measure write failed. */
  measuresFailed: number
  actionsCaptureOnly: number
  actionsSkippedDenied: number
  /** A session or action list item had no id, so later action reads were skipped. */
  actionIdMissing: boolean
  stopReason: NoahEsHarvestStopReason | null
}

/**
 * Operator submit body. Format is enforced in the service.
 * Extra fields such as portalUrl are ignored.
 */
export const noahEsStartBodySchema = z
  .object({
    tenantId: z.string().max(200),
  })
  .strip()
