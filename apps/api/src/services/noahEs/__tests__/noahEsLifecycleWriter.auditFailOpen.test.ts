import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'

const { appendAuditEventMock } = vi.hoisted(() => ({
  appendAuditEventMock: vi.fn(),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: appendAuditEventMock,
}))

import { NOAH_ES_EVENT_AUDIT_FAILED_PHRASE } from '../noahEsAuditFailureLog'
import { auditChange, type LifecycleApplyResult } from '../noahEsLifecycleWriter'

const fakeDataSource = {} as DataSource

function changedResult(overrides: Partial<LifecycleApplyResult> = {}): LifecycleApplyResult {
  return {
    outcome: 'patient_merged',
    changed: true,
    patientIds: [101, 202, 303],
    movedActions: 2,
    movedMeasures: 1,
    measureKeptOnSource: 0,
    ...overrides,
  }
}

describe('noahEsLifecycleWriter auditChange fail-open', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    appendAuditEventMock.mockReset()
  })

  it('writes nothing and logs nothing when changed is false', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await auditChange(
      fakeDataSource,
      { orgId: 4, connectionId: 7, eventId: '99' },
      changedResult({ outcome: 'already_deleted', changed: false, patientIds: [] }),
    )

    expect(appendAuditEventMock).not.toHaveBeenCalled()
    expect(errSpy).not.toHaveBeenCalled()
  })

  it('continues the patient audit loop when the connection audit insert throws', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    appendAuditEventMock.mockImplementation(async (_ds, event: { resourceType: string }) => {
      if (event.resourceType === 'noah_es_connection') {
        throw new Error('connection audit failed')
      }
    })

    await expect(
      auditChange(fakeDataSource, { orgId: 4, connectionId: 7, eventId: '42' }, changedResult()),
    ).resolves.toBeUndefined()

    expect(appendAuditEventMock).toHaveBeenCalledTimes(4)
    expect(errSpy).toHaveBeenCalledTimes(1)
    const [phrase, payload] = errSpy.mock.calls[0] as [string, string]
    expect(phrase).toBe(NOAH_ES_EVENT_AUDIT_FAILED_PHRASE)
    expect(JSON.parse(payload)).toEqual({
      action: 'noah_es.lifecycle.apply',
      resourceType: 'noah_es_connection',
      resourceId: 7,
      actorOrgId: 4,
      outcome: 'patient_merged',
      noahEsEventId: '42',
      requestId: expect.stringMatching(/^[0-9a-f]{16}$/),
      errorName: 'Error',
    })
  })

  it('logs every failing patient insert and continues remaining patient inserts without rethrowing', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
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

    await expect(
      auditChange(fakeDataSource, { orgId: 4, connectionId: 7, eventId: '88' }, changedResult()),
    ).resolves.toBeUndefined()

    // 1 connection + 3 distinct patient rows all attempted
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
        outcome: 'patient_merged',
        noahEsEventId: '88',
        errorName: 'RangeError',
      })
      expect(entry.record.requestId).toMatch(/^[0-9a-f]{16}$/)
    }
  })
})
