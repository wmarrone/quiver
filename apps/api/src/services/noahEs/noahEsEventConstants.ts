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
 * Values of HIMSA's `EventSubscriptionType` enum in the QA swagger that Quiver applies.
 * `PatientFieldRequirementsUpdated` is not subscribed.
 */
export const NOAH_ES_SUBSCRIBED_EVENT_TYPES = [
  'PatientCreated',
  'PatientUpdated',
  'PatientDeleted',
  'PatientMerged',
  'ActionCreated',
  'ActionUpdated',
  'ActionDeleted',
  'AppPermissionsUpdated',
] as const

export type NoahEsSubscribedEventType = (typeof NOAH_ES_SUBSCRIBED_EVENT_TYPES)[number]

export const NOAH_ES_HANDLER_KINDS = [
  'patient',
  'action',
  'permissions',
  'patient_deleted',
  'patient_merged',
  'action_deleted',
  'field_requirements',
  'ignored',
] as const

export type NoahEsHandlerKind = (typeof NOAH_ES_HANDLER_KINDS)[number]

const HANDLER_BY_TYPE: Record<string, NoahEsHandlerKind> = {
  PatientCreated: 'patient',
  PatientUpdated: 'patient',
  PatientDeleted: 'patient_deleted',
  PatientMerged: 'patient_merged',
  ActionCreated: 'action',
  ActionUpdated: 'action',
  ActionDeleted: 'action_deleted',
  AppPermissionsUpdated: 'permissions',
  PatientFieldRequirementsUpdated: 'field_requirements',
}

export function noahEsEventHandlerKind(eventType: string): NoahEsHandlerKind {
  const known = HANDLER_BY_TYPE[eventType]
  if (known == null) return 'ignored'
  switch (known) {
    case 'patient':
    case 'action':
    case 'permissions':
    case 'patient_deleted':
    case 'patient_merged':
    case 'action_deleted':
    case 'field_requirements':
    case 'ignored':
      return known
    default: {
      const exhaustive: never = known
      return exhaustive
    }
  }
}
