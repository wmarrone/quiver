import type { DataSource } from 'typeorm'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import {
  NOAH_ES_AUDIT_ACTIONS,
  NOAH_ES_AUDIT_RESOURCE_TYPES,
  NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
  NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
  type NoahEsAuditAction,
  type NoahEsAuditResourceType,
} from './noahEsAuditFailureLog'

const ALLOWED_ACTIONS = new Set<string>(NOAH_ES_AUDIT_ACTIONS)
const ALLOWED_RESOURCE_TYPES = new Set<string>(NOAH_ES_AUDIT_RESOURCE_TYPES)
const OUTCOME_TOKEN_PATTERN = /^[a-z0-9_]{1,64}$/
const NUMERIC_ID_PATTERN = /^\d{1,20}$/
const REQUEST_ID_PATTERN = /^[0-9a-f]{16}$/
const RETENTION_WINDOW_MS = 365 * 24 * 60 * 60 * 1000

export interface ParsedNoahEsAuditFailureEntry {
  action: NoahEsAuditAction
  resourceType: NoahEsAuditResourceType
  resourceId: number | null
  actorOrgId: number
  outcome: string
  noahEsEventId: string | null
  originalRequestId: string
  originalTimestamp: string
}

export interface NoahEsAuditReplayInputLine {
  line: string
  timestampIso: string
}

export interface NoahEsAuditReplaySummary {
  replayed: number
  skippedDuplicate: number
  unreplayable: number
}

function extractJsonAfterPhrase(line: string): string | null {
  for (const phrase of [NOAH_ES_EVENT_AUDIT_FAILED_PHRASE, NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE]) {
    const idx = line.indexOf(phrase)
    if (idx >= 0) {
      const rest = line.slice(idx + phrase.length).trim()
      if (rest.startsWith('{')) return rest
    }
  }
  return null
}

/**
 * Parses a structured CloudWatch failure line emitted by `appendNoahEsAuditFailOpen`
 * and validates that its timestamp is within the 365-day retention/replay window.
 */
export function parseNoahEsAuditFailureLine(
  line: string,
  timestampIso: string,
  now: Date = new Date(),
): ParsedNoahEsAuditFailureEntry | null {
  const tsMs = Date.parse(timestampIso)
  if (!Number.isFinite(tsMs)) return null
  const ageMs = now.getTime() - tsMs
  if (ageMs < 0 || ageMs > RETENTION_WINDOW_MS) return null

  const jsonPart = extractJsonAfterPhrase(line)
  if (jsonPart == null) return null

  let raw: unknown
  try {
    raw = JSON.parse(jsonPart)
  } catch {
    return null
  }
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>

  if (typeof rec.action !== 'string' || !ALLOWED_ACTIONS.has(rec.action)) return null
  if (typeof rec.resourceType !== 'string' || !ALLOWED_RESOURCE_TYPES.has(rec.resourceType)) {
    return null
  }
  if (
    rec.resourceId !== null &&
    (typeof rec.resourceId !== 'number' || !Number.isInteger(rec.resourceId))
  ) {
    return null
  }
  if (typeof rec.actorOrgId !== 'number' || !Number.isInteger(rec.actorOrgId)) return null
  if (typeof rec.outcome !== 'string' || !OUTCOME_TOKEN_PATTERN.test(rec.outcome)) return null
  if (
    rec.noahEsEventId !== null &&
    (typeof rec.noahEsEventId !== 'string' || !NUMERIC_ID_PATTERN.test(rec.noahEsEventId))
  ) {
    return null
  }
  if (typeof rec.requestId !== 'string' || !REQUEST_ID_PATTERN.test(rec.requestId)) return null

  return {
    action: rec.action as NoahEsAuditAction,
    resourceType: rec.resourceType as NoahEsAuditResourceType,
    resourceId: rec.resourceId,
    actorOrgId: rec.actorOrgId,
    outcome: rec.outcome,
    noahEsEventId: rec.noahEsEventId,
    originalRequestId: rec.requestId,
    originalTimestamp: new Date(tsMs).toISOString(),
  }
}

async function alreadyRecorded(
  dataSource: DataSource,
  entry: ParsedNoahEsAuditFailureEntry,
): Promise<boolean> {
  // Uses IX_audit_resource_type_id_created (resource_type, resource_id, created_at)
  // before evaluating the MySQL JSON path predicate.
  const rows = (await dataSource.query(
    `SELECT COUNT(*) AS found
      FROM audit_log
      WHERE resource_type = ?
        AND resource_id <=> ?
        AND created_at >= ?
        AND (
          JSON_UNQUOTE(JSON_EXTRACT(details, '$.originalRequestId')) = ?
          OR JSON_UNQUOTE(JSON_EXTRACT(details, '$.requestId')) = ?
        )`,
    [
      entry.resourceType,
      entry.resourceId,
      new Date(entry.originalTimestamp),
      entry.originalRequestId,
      entry.originalRequestId,
    ],
  )) as Array<{ found: number | string }>
  return Number(rows[0]?.found ?? 0) > 0
}

/**
 * Replays missed NOAH ES `audit_log` rows through the standard append-only writer
 * (`appendAuditEvent`), marked with `backfilled: true`, `originalTimestamp`, and
 * `originalRequestId`.
 */
export async function replayMissedNoahEsAuditEvents(
  dataSource: DataSource,
  lines: readonly NoahEsAuditReplayInputLine[],
  options?: { dryRun?: boolean; now?: Date },
): Promise<NoahEsAuditReplaySummary> {
  const dryRun = options?.dryRun ?? false
  const now = options?.now ?? new Date()
  const summary: NoahEsAuditReplaySummary = {
    replayed: 0,
    skippedDuplicate: 0,
    unreplayable: 0,
  }

  for (const item of lines) {
    const parsed = parseNoahEsAuditFailureLine(item.line, item.timestampIso, now)
    if (parsed == null) {
      summary.unreplayable += 1
      continue
    }
    if (await alreadyRecorded(dataSource, parsed)) {
      summary.skippedDuplicate += 1
      continue
    }
    if (!dryRun) {
      await appendAuditEvent(dataSource, {
        action: parsed.action,
        actorUserId: null,
        actorOrgId: parsed.actorOrgId,
        effectiveOrgId: parsed.actorOrgId,
        resourceType: parsed.resourceType,
        resourceId: parsed.resourceId,
        details: {
          outcome: parsed.outcome,
          ...(parsed.noahEsEventId != null ? { eventId: parsed.noahEsEventId } : {}),
          backfilled: true,
          originalTimestamp: parsed.originalTimestamp,
          originalRequestId: parsed.originalRequestId,
        },
        ipAddress: '127.0.0.1',
        requestPath: '/internal/noah-es-audit-replay',
        requestMethod: 'POST',
      })
    }
    summary.replayed += 1
  }

  return summary
}
