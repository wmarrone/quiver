import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, QueryRunner } from 'typeorm'

const { appendAuditEventMock } = vi.hoisted(() => ({
  appendAuditEventMock: vi.fn(),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: appendAuditEventMock,
}))

import { NOAH_ES_EVENT_AUDIT_FAILED_PHRASE } from '../noahEsAuditFailureLog'
import { applyPatientDeleted } from '../noahEsLifecycleWriter'
import * as patientAudit from '../noahEsPatientAudit'

const GUID = '12345678-1234-1234-1234-1234567890ab'

function buildLifecycleDataSource(options: { alreadyDeleted?: boolean } = {}): DataSource {
  const qr = {
    connect: vi.fn(async () => undefined),
    startTransaction: vi.fn(async () => undefined),
    commitTransaction: vi.fn(async () => undefined),
    rollbackTransaction: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
    query: vi.fn(async (sql: string) => {
      if (sql.includes('FROM cdr_patient')) {
        return [
          {
            id: 101,
            ehrSystem: 'noah_es',
            ehrId: GUID,
            noahPatientGuid: GUID,
            noahDeletedAt: options.alreadyDeleted ? new Date('2026-12-01T00:00:00Z') : null,
            noahMergedIntoPatientId: null,
            sourceCaptureId: null,
          },
        ]
      }
      if (sql.includes('FROM noah_es_guid_tombstone')) {
        return options.alreadyDeleted
          ? [
              {
                noahGuid: GUID,
                kind: 'deleted',
                mergedIntoGuid: null,
                patientId: 101,
                transmissionAt: new Date('2026-12-01T00:00:00Z'),
                createdAt: new Date('2026-12-01T00:00:00Z'),
              },
            ]
          : []
      }
      if (sql.includes('UPDATE cdr_patient SET noah_deleted_at')) {
        return { affectedRows: 1 }
      }
      return []
    }),
  } as unknown as QueryRunner

  return {
    createQueryRunner: () => qr,
  } as unknown as DataSource
}

describe('noahEsLifecycleWriter fail-open audit via public applyPatientDeleted', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    appendAuditEventMock.mockReset()
  })

  it('writes nothing and logs nothing when the lifecycle handler returns changed === false', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ds = buildLifecycleDataSource({ alreadyDeleted: true })

    const result = await applyPatientDeleted(ds, {
      orgId: 4,
      connectionId: 7,
      eventId: '99',
      guid: GUID,
      transmissionAt: new Date('2026-12-04T00:00:00Z'),
    })

    expect(result.changed).toBe(false)
    expect(result.outcome).toBe('already_deleted')
    expect(appendAuditEventMock).not.toHaveBeenCalled()
    expect(errSpy).not.toHaveBeenCalled()
  })

  it('continues the patient audit loop and resolves fail-open when the connection audit insert throws', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    appendAuditEventMock.mockImplementation(async (_ds, event: { resourceType: string }) => {
      if (event.resourceType === 'noah_es_connection') {
        throw new Error('connection audit failed')
      }
    })
    const ds = buildLifecycleDataSource()

    const result = await applyPatientDeleted(ds, {
      orgId: 4,
      connectionId: 7,
      eventId: '42',
      guid: GUID,
      transmissionAt: new Date('2026-12-04T00:00:00Z'),
    })

    expect(result.changed).toBe(true)
    expect(result.outcome).toBe('patient_deleted')
    expect(appendAuditEventMock).toHaveBeenCalledTimes(2)
    expect(errSpy).toHaveBeenCalledTimes(1)
    const [phrase, payload] = errSpy.mock.calls[0] as [string, string]
    expect(phrase).toBe(NOAH_ES_EVENT_AUDIT_FAILED_PHRASE)
    expect(JSON.parse(payload)).toEqual({
      action: 'noah_es.lifecycle.apply',
      resourceType: 'noah_es_connection',
      resourceId: 7,
      actorOrgId: 4,
      outcome: 'patient_deleted',
      noahEsEventId: '42',
      requestId: expect.stringMatching(/^[0-9a-f]{16}$/),
      errorName: 'Error',
    })
  })

  it('logs every failing patient insert and continues remaining patient inserts without rethrowing', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const originalImpl = patientAudit.noahEsLifecyclePatientAudits
    vi.spyOn(patientAudit, 'noahEsLifecyclePatientAudits').mockImplementationOnce((input) =>
      originalImpl({ ...input, patientIds: [101, 202, 303] }),
    )
    appendAuditEventMock.mockImplementation(
      async (_ds, event: { resourceType: string; resourceId: number | null }) => {
        if (
          event.resourceType === 'cdr_patient' &&
          (event.resourceId === 101 || event.resourceId === 303)
        ) {
          throw new RangeError('patient audit write failed')
        }
      },
    )
    const ds = buildLifecycleDataSource()

    const result = await applyPatientDeleted(ds, {
      orgId: 4,
      connectionId: 7,
      eventId: '88',
      guid: GUID,
      transmissionAt: new Date('2026-12-04T00:00:00Z'),
    })

    expect(result.changed).toBe(true)
    expect(result.outcome).toBe('patient_deleted')
    // 1 connection + 3 patient rows all attempted
    expect(appendAuditEventMock).toHaveBeenCalledTimes(4)
    expect(errSpy).toHaveBeenCalledTimes(2)

    const logged = errSpy.mock.calls.map(([phrase, payload]) => ({
      phrase,
      record: JSON.parse(String(payload)) as Record<string, unknown>,
    }))
    expect(logged.map((entry) => entry.phrase)).toEqual([
      NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
      NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
    ])
    expect(logged.map((entry) => entry.record.resourceId)).toEqual([101, 303])
    for (const entry of logged) {
      expect(entry.record).toMatchObject({
        action: 'noah_es.lifecycle.apply',
        resourceType: 'cdr_patient',
        actorOrgId: 4,
        outcome: 'patient_deleted',
        noahEsEventId: '88',
        errorName: 'RangeError',
      })
      expect(entry.record.requestId).toMatch(/^[0-9a-f]{16}$/)
    }
  })
})
