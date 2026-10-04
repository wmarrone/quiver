/** Two minutes. Event rows and the event lease use this, not the six-hour ingest window. */
export const NOAH_ES_EVENT_HEARTBEAT_STALE_MS = 120_000

export const NOAH_ES_EVENT_LEASE_MS = 120_000

/** A write echo older than this is not a match. */
export const NOAH_ES_ECHO_TTL_MS = 10 * 60 * 1000

export const NOAH_ES_EVENT_ATTEMPT_CAP = 5

/** One pass claims at most this many batches, then exits so the next kick can run. */
export const NOAH_ES_EVENT_DRAIN_MAX_BATCHES = 8

export const NOAH_ES_EVENT_FIELD_LIMITS = {
  notificationEventId: 128,
  eventType: 64,
  resourceId: 128,
  href: 2048,
  correlationId: 128,
  tenantId: 128,
} as const

export const NOAH_ES_EVENT_DRAIN_SOURCE_REF = 'noah-es-event-drain'

export const NOAH_ES_RETRY_AFTER_CAP_MS = 60_000

export const NOAH_ES_CHALLENGE_MAX_CHARS = 256

export const NOAH_ES_WEBHOOK_IP_WINDOW_MS = 60_000

export const NOAH_ES_WEBHOOK_IP_MAX = 120

/**
 * Values of HIMSA's `EventSubscriptionType` enum in the QA swagger.
 * `PatientUpdated` is the chart-change event; delete and merge events are not subscribed.
 */
export const NOAH_ES_SUBSCRIBED_EVENT_TYPES = [
  'PatientCreated',
  'PatientUpdated',
  'ActionCreated',
  'ActionUpdated',
  'AppPermissionsUpdated',
] as const

export type NoahEsSubscribedEventType = (typeof NOAH_ES_SUBSCRIBED_EVENT_TYPES)[number]

export const NOAH_ES_PATIENT_EVENT_TYPES = new Set<string>(['PatientCreated', 'PatientUpdated'])

export const NOAH_ES_ACTION_EVENT_TYPES = new Set<string>(['ActionCreated', 'ActionUpdated'])

export function noahEsEventHandlerKind(
  eventType: string,
): 'patient' | 'action' | 'permissions' | 'ignored' {
  if (NOAH_ES_PATIENT_EVENT_TYPES.has(eventType)) return 'patient'
  if (NOAH_ES_ACTION_EVENT_TYPES.has(eventType)) return 'action'
  if (eventType === 'AppPermissionsUpdated') return 'permissions'
  return 'ignored'
}
