import { randomBytes } from 'node:crypto'
import type { DataSource } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { appendAuditEvent } from '../audit/AuditLogWriter'

export const NOAH_ES_EVENT_AUDIT_FAILED_PHRASE = 'NOAH ES event audit failed' as const
export const NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE = 'NOAH ES harvest audit failed' as const

export type NoahEsAuditFailurePhrase =
  | typeof NOAH_ES_EVENT_AUDIT_FAILED_PHRASE
  | typeof NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE

export const NOAH_ES_AUDIT_ACTIONS = [
  'noah_es.action.write',
  'noah_es.lifecycle.apply',
  'noah_es.event.fetch',
  'noah_es.event.grant_refresh',
  'noah_es.grant.refresh',
  'noah_es.connection.view',
  'noah_es.connection.read_probe',
  'noah_es.connection.submit',
  CDR_AUDIT_ACTIONS.ingestionRun.start,
  CDR_AUDIT_ACTIONS.ingestionRun.finish,
] as const

export type NoahEsAuditAction = (typeof NOAH_ES_AUDIT_ACTIONS)[number]

export const NOAH_ES_AUDIT_RESOURCE_TYPES = [
  'noah_es_connection',
  'cdr_patient',
  'cdr_ingestion_run',
] as const

export type NoahEsAuditResourceType = (typeof NOAH_ES_AUDIT_RESOURCE_TYPES)[number]

const ALLOWED_ACTIONS = new Set<string>(NOAH_ES_AUDIT_ACTIONS)
const ALLOWED_RESOURCE_TYPES = new Set<string>(NOAH_ES_AUDIT_RESOURCE_TYPES)
const OUTCOME_TOKEN_PATTERN = /^[a-z0-9_]{1,64}$/
const NUMERIC_ID_PATTERN = /^\d{1,20}$/
const ERROR_NAME_PATTERN = /^[A-Za-z0-9_]{1,64}$/
const REQUEST_ID_PATTERN = /^[0-9a-f]{16}$/

export function isAllowedNoahEsAuditAction(value: unknown): value is NoahEsAuditAction {
  return typeof value === 'string' && ALLOWED_ACTIONS.has(value)
}

export function isAllowedNoahEsAuditResourceType(value: unknown): value is NoahEsAuditResourceType {
  return typeof value === 'string' && ALLOWED_RESOURCE_TYPES.has(value)
}

export function isValidNoahEsOutcomeToken(value: unknown): value is string {
  return typeof value === 'string' && OUTCOME_TOKEN_PATTERN.test(value)
}

export function isValidNoahEsNumericId(value: unknown): value is string {
  return typeof value === 'string' && NUMERIC_ID_PATTERN.test(value)
}

export function isValidNoahEsRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value)
}

export interface NoahEsAuditFailureRecord {
  action: NoahEsAuditAction | 'invalid_action'
  resourceType: NoahEsAuditResourceType | 'invalid_resource_type'
  resourceId: number | null
  actorOrgId: number | null
  outcome: string
  noahEsEventId: string | null
  requestId: string
  errorName: string
}

export type NoahEsFailOpenAuditEvent = Parameters<typeof appendAuditEvent>[1]

function sanitizeAction(action: string): NoahEsAuditAction | 'invalid_action' {
  return ALLOWED_ACTIONS.has(action) ? (action as NoahEsAuditAction) : 'invalid_action'
}

function sanitizeResourceType(
  resourceType: string,
): NoahEsAuditResourceType | 'invalid_resource_type' {
  return ALLOWED_RESOURCE_TYPES.has(resourceType)
    ? (resourceType as NoahEsAuditResourceType)
    : 'invalid_resource_type'
}

function sanitizeInteger(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null
}

function sanitizeOutcome(outcome: string): string {
  return OUTCOME_TOKEN_PATTERN.test(outcome) ? outcome : 'invalid_outcome'
}

function sanitizeNumericId(id: string | null | undefined): string | null {
  return typeof id === 'string' && NUMERIC_ID_PATTERN.test(id) ? id : null
}

function sanitizeErrorName(err: unknown): string {
  if (err instanceof Error && ERROR_NAME_PATTERN.test(err.name)) {
    return err.name
  }
  return 'Error'
}

function resolveRequestId(details: Record<string, unknown>): string {
  const existing = details.requestId
  if (typeof existing === 'string' && REQUEST_ID_PATTERN.test(existing)) {
    return existing
  }
  return randomBytes(8).toString('hex')
}

/**
 * Appends an audit event fail-open. Injects a shared `requestId` into `details`
 * before inserting and, on failure, emits the exact CloudWatch metric-filter
 * phrase followed by a strictly allowlisted JSON record (internal numeric IDs
 * and enum tokens only — never PHI, guids, hrefs, names, raw `details`, or
 * `err.message`).
 */
export async function appendNoahEsAuditFailOpen(
  dataSource: DataSource,
  input: {
    phrase: NoahEsAuditFailurePhrase
    event: NoahEsFailOpenAuditEvent
    outcome: string
    noahEsEventId: string | null
  },
): Promise<void> {
  const requestId = resolveRequestId(input.event.details)
  const eventWithRequestId: NoahEsFailOpenAuditEvent = {
    ...input.event,
    details: { ...input.event.details, requestId },
  }
  try {
    await appendAuditEvent(dataSource, eventWithRequestId)
  } catch (err) {
    const record: NoahEsAuditFailureRecord = {
      action: sanitizeAction(input.event.action),
      resourceType: sanitizeResourceType(input.event.resourceType),
      resourceId: sanitizeInteger(input.event.resourceId),
      actorOrgId: sanitizeInteger(input.event.actorOrgId),
      outcome: sanitizeOutcome(input.outcome),
      noahEsEventId: sanitizeNumericId(input.noahEsEventId),
      requestId,
      errorName: sanitizeErrorName(err),
    }
    console.error(input.phrase, JSON.stringify(record))
  }
}
