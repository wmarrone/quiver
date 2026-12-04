import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'

const { appendAuditEventMock } = vi.hoisted(() => ({
  appendAuditEventMock: vi.fn(),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: appendAuditEventMock,
}))

import {
  NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
  NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
} from '../noahEsAuditFailureLog'
import {
  AUDIT_REPLAY_DUPLICATE_LOOKBACK_MS,
  parseNoahEsAuditFailureLine,
  replayMissedNoahEsAuditEvents,
} from '../noahEsAuditReplay'

const NOW = new Date('2026-12-04T12:00:00.000Z')

function sampleEventLine(overrides: Record<string, unknown> = {}): string {
  const payload = {
    action: 'noah_es.action.write',
    resourceType: 'cdr_patient',
    resourceId: 501,
    actorOrgId: 4,
    outcome: 'capture_only',
    noahEsEventId: '991',
    requestId: '0123456789abcdef',
    errorName: 'Error',
    ...overrides,
  }
  return `${NOAH_ES_EVENT_AUDIT_FAILED_PHRASE} ${JSON.stringify(payload)}`
}

describe('noahEsAuditReplay', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    appendAuditEventMock.mockReset()
  })

  it('parses valid event and harvest audit failure lines', () => {
    const parsed = parseNoahEsAuditFailureLine(sampleEventLine(), '2026-12-01T08:00:00.000Z', NOW)
    expect(parsed).toEqual({
      action: 'noah_es.action.write',
      resourceType: 'cdr_patient',
      resourceId: 501,
      actorOrgId: 4,
      outcome: 'capture_only',
      noahEsEventId: '991',
      originalRequestId: '0123456789abcdef',
      originalTimestamp: '2026-12-01T08:00:00.000Z',
    })

    const harvestLine = `${NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE} ${JSON.stringify({
      action: 'cdr_ingestion_run.finish',
      resourceType: 'cdr_ingestion_run',
      resourceId: 12,
      actorOrgId: 4,
      outcome: 'succeeded',
      noahEsEventId: null,
      requestId: 'fedcba9876543210',
      errorName: 'Error',
    })}`
    expect(parseNoahEsAuditFailureLine(harvestLine, '2026-12-02T08:00:00.000Z', NOW)).toMatchObject(
      {
        action: 'cdr_ingestion_run.finish',
        resourceType: 'cdr_ingestion_run',
        resourceId: 12,
        noahEsEventId: null,
        originalRequestId: 'fedcba9876543210',
      },
    )
  })

  it('rejects lines outside the 365-day retention window or with invalid fields', () => {
    // 366 days old
    expect(
      parseNoahEsAuditFailureLine(sampleEventLine(), '2025-12-03T11:59:59.000Z', NOW),
    ).toBeNull()
    // Invalid action
    expect(
      parseNoahEsAuditFailureLine(
        sampleEventLine({ action: 'invalid_action' }),
        '2026-12-01T08:00:00.000Z',
        NOW,
      ),
    ).toBeNull()
    // Non-numeric event ID
    expect(
      parseNoahEsAuditFailureLine(
        sampleEventLine({ noahEsEventId: 'not-a-number' }),
        '2026-12-01T08:00:00.000Z',
        NOW,
      ),
    ).toBeNull()
    // Unrelated line
    expect(
      parseNoahEsAuditFailureLine('some other log line', '2026-12-01T08:00:00.000Z', NOW),
    ).toBeNull()
  })

  it('replays missed rows via appendAuditEvent with backfilled metadata and skips duplicates', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ found: 0 }])
      .mockResolvedValueOnce([{ found: 1 }])
    const ds = { query } as unknown as DataSource

    const summary = await replayMissedNoahEsAuditEvents(
      ds,
      [
        { line: sampleEventLine(), timestampIso: '2026-12-01T08:00:00.000Z' },
        {
          line: sampleEventLine({ requestId: 'aaaaaaaaaaaaaaaa' }),
          timestampIso: '2026-12-01T09:00:00.000Z',
        },
        { line: 'unparseable', timestampIso: '2026-12-01T09:00:00.000Z' },
      ],
      { now: NOW },
    )

    expect(summary).toEqual({ replayed: 1, skippedDuplicate: 1, unreplayable: 1 })
    expect(query).toHaveBeenCalledTimes(2)
    expect(String(query.mock.calls[0]?.[0])).toContain('JSON_UNQUOTE(JSON_EXTRACT(details')
    const queryParams = query.mock.calls[0]?.[1] as unknown[]
    expect(queryParams[2]).toEqual(
      new Date(Date.parse('2026-12-01T08:00:00.000Z') - AUDIT_REPLAY_DUPLICATE_LOOKBACK_MS),
    )
    expect(appendAuditEventMock).toHaveBeenCalledTimes(1)
    expect(appendAuditEventMock).toHaveBeenCalledWith(ds, {
      action: 'noah_es.action.write',
      actorUserId: null,
      actorOrgId: 4,
      effectiveOrgId: 4,
      resourceType: 'cdr_patient',
      resourceId: 501,
      details: {
        outcome: 'capture_only',
        eventId: '991',
        backfilled: true,
        originalTimestamp: '2026-12-01T08:00:00.000Z',
        originalRequestId: '0123456789abcdef',
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/noah-es-audit-replay',
      requestMethod: 'POST',
    })
  })

  it('writes nothing to the database when dryRun is true', async () => {
    const query = vi.fn().mockResolvedValue([{ found: 0 }])
    const ds = { query } as unknown as DataSource

    const summary = await replayMissedNoahEsAuditEvents(
      ds,
      [{ line: sampleEventLine(), timestampIso: '2026-12-01T08:00:00.000Z' }],
      { dryRun: true, now: NOW },
    )

    expect(summary).toEqual({ replayed: 1, skippedDuplicate: 0, unreplayable: 0 })
    expect(appendAuditEventMock).not.toHaveBeenCalled()
  })
})
