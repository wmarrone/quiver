import { z } from 'zod'
import type { NoahParseRejectionReason } from './noahParseRejection.js'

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

/** Why a harvest stopped early (`stopped` or `failed`). Absent on a run that completed or is still going. */
export type NoahEsHarvestStopReason =
  | 'not_connected'
  | 'credentials_rejected'
  | 'list_failed'
  | 'failure_cap'

export const NOAH_ES_ACTIVITY_WINDOWS = ['1d', '7d', '30d'] as const
export type NoahEsActivityWindow = (typeof NOAH_ES_ACTIVITY_WINDOWS)[number]

export const NOAH_ES_ACTIVITY_NOTICE_KINDS = [
  'patient_created',
  'patient_updated',
  'action_created',
  'action_updated',
  'permissions',
  'other',
] as const
export type NoahEsActivityNoticeKind = (typeof NOAH_ES_ACTIVITY_NOTICE_KINDS)[number]

export const NOAH_ES_ACTIVITY_EFFECTS = [
  'patient_added',
  'chart_refreshed',
  'measure',
  'capture_only',
  'collapsed',
  'self_echo',
  'grant_refresh',
  'failed',
  'waiting',
  'ignored',
] as const
export type NoahEsActivityEffect = (typeof NOAH_ES_ACTIVITY_EFFECTS)[number]

export const NOAH_ES_ACTIVITY_MATCHES = ['guid', 'name', 'patient_no'] as const
export type NoahEsActivityMatchBy = (typeof NOAH_ES_ACTIVITY_MATCHES)[number]

/** Closed failure codes stored on `noah_es_event.outcome`. Anything else is `other`. */
export const NOAH_ES_ACTIVITY_FAILURES = [
  'ambiguous',
  'patient_missing',
  'guid_missing',
  'forbidden',
  'fetch_rejected',
  'project_failed',
  'tenant_mismatch',
  'grant_refresh_failed',
  'chart_refused',
  'patient_retired',
  'href_rejected',
  'session_missing',
  'merge_parties_missing',
  'attempt_cap',
  'other',
] as const
export type NoahEsActivityFailure = (typeof NOAH_ES_ACTIVITY_FAILURES)[number]
export type NoahEsKnownActivityFailure = Exclude<NoahEsActivityFailure, 'other'>

export type NoahEsActivityPatient = {
  slug: string
  displayName: string
}

/** One notice. Not addressable. No HIMSA id, href, or session GUID. */
export type NoahEsActivityNotice = {
  receivedAt: string
  kind: NoahEsActivityNoticeKind
  kindLabel: string
  effect: NoahEsActivityEffect
  label: string
  matchBy: NoahEsActivityMatchBy | null
  failure: NoahEsActivityFailure | null
  patient: NoahEsActivityPatient | null
  dataTypeLabel: string | null
  firstSessionFromNotice: boolean
}

export type NoahEsActivityFailureCount = {
  outcome: NoahEsActivityFailure
  label: string
  count: number
}

export type NoahEsActivitySummary = {
  patientsAdded: number
  chartsRefreshed: number
  sessionsFirstStored: number
  measureNotices: number
  captureOnlyNotices: number
  collapsedNotices: number
  selfEchoNotices: number
  grantRefreshes: number
  failed: NoahEsActivityFailureCount[]
  /** Pending or running for the practice, including notices older than the window. */
  waiting: number
}

export type NoahEsActivityCollapse = {
  startedAt: string
  harvest: NoahEsHarvestRunSummary
}

export type NoahEsActivityResponse = {
  window: NoahEsActivityWindow
  summary: NoahEsActivitySummary
  collapses: NoahEsActivityCollapse[]
  notices: NoahEsActivityNotice[]
  nextCursor: string | null
}

export function noahEsActivityKindLabel(kind: NoahEsActivityNoticeKind): string {
  switch (kind) {
    case 'patient_created':
      return 'Patient created'
    case 'patient_updated':
      return 'Patient updated'
    case 'action_created':
      return 'Action created'
    case 'action_updated':
      return 'Action updated'
    case 'permissions':
      return 'Permissions'
    case 'other':
      return 'Notice'
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

export function noahEsActivityFailureLabel(failure: NoahEsActivityFailure): string {
  switch (failure) {
    case 'ambiguous':
      return 'Patient not matched'
    case 'patient_missing':
      return 'Patient not in CDR'
    case 'guid_missing':
      return 'Patient id missing'
    case 'forbidden':
      return 'NOAH refused the read'
    case 'fetch_rejected':
      return 'NOAH rejected the read'
    case 'project_failed':
      return 'CDR write failed'
    case 'tenant_mismatch':
      return 'Tenant did not match'
    case 'grant_refresh_failed':
      return 'Grant refresh failed'
    case 'chart_refused':
      return 'Chart too large to store'
    case 'patient_retired':
      return 'Patient chart inactive'
    case 'href_rejected':
      return 'Notice link rejected'
    case 'session_missing':
      return 'Session not found'
    case 'merge_parties_missing':
      return 'Merge parties missing'
    case 'attempt_cap':
      return 'Retry limit reached'
    case 'other':
      return 'Failed'
    default: {
      const _exhaustive: never = failure
      return _exhaustive
    }
  }
}

export function noahEsActivityEffectLabel(
  effect: NoahEsActivityEffect,
  matchBy: NoahEsActivityMatchBy | null,
  failure: NoahEsActivityFailure | null,
): string {
  switch (effect) {
    case 'patient_added':
      return 'Patient added'
    case 'chart_refreshed':
      if (matchBy === 'guid') return 'Chart refreshed, matched by Noah id'
      if (matchBy === 'name') return 'Chart refreshed, matched by name'
      if (matchBy === 'patient_no') return 'Chart refreshed, matched by chart number'
      return 'Chart refreshed'
    case 'measure':
      return 'Measure written'
    case 'capture_only':
      return 'Stored, not a measure'
    case 'collapsed':
      return 'Folded into a harvest'
    case 'self_echo':
      return 'Ignored as our own write'
    case 'grant_refresh':
      return 'Grant refreshed'
    case 'failed':
      return failure == null ? 'Failed' : noahEsActivityFailureLabel(failure)
    case 'waiting':
      return 'Waiting'
    case 'ignored':
      return 'Ignored'
    default: {
      const _exhaustive: never = effect
      return _exhaustive
    }
  }
}

/** Operator harvest card. Statuses match `cdr_ingestion_run`. */
export type NoahEsHarvestRunSummary = {
  status: 'running' | 'succeeded' | 'partial' | 'stopped' | 'failed' | 'interrupted'
  patientsSeen: number
  patientsFailed: number
  actionsCaptured: number
  measuresWritten: number
  /** The action capture is stored and the measure write failed. */
  measuresFailed: number
  actionsCaptureOnly: number
  actionsSkippedDenied: number
  /** Rejection counts by reason. Zero means none of that reason. */
  parseRejected: Record<NoahParseRejectionReason, number>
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
