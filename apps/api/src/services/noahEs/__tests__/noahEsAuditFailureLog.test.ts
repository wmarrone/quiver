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
  appendNoahEsAuditFailOpen,
} from '../noahEsAuditFailureLog'

const fakeDataSource = {} as DataSource

describe('appendNoahEsAuditFailOpen', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    appendAuditEventMock.mockReset()
  })

  it('injects a 16-hex requestId into details and forwards the finished event to appendAuditEvent', async () => {
    appendAuditEventMock.mockResolvedValueOnce(undefined)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await appendNoahEsAuditFailOpen(fakeDataSource, {
      phrase: NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
      event: {
        action: 'noah_es.action.write',
        actorUserId: null,
        actorOrgId: 42,
        effectiveOrgId: 42,
        resourceType: 'cdr_patient',
        resourceId: 901,
        details: { eventId: '555', extraSecret: 'should-stay-in-db-only' },
        ipAddress: '127.0.0.1',
        requestPath: '/internal/noah-es-event-drain',
        requestMethod: 'POST',
      },
      outcome: 'capture_only',
      noahEsEventId: '555',
    })

    expect(appendAuditEventMock).toHaveBeenCalledTimes(1)
    const [, passedEvent] = appendAuditEventMock.mock.calls[0] as [
      DataSource,
      { details: Record<string, unknown> },
    ]
    expect(passedEvent.details.eventId).toBe('555')
    expect(passedEvent.details.requestId).toMatch(/^[0-9a-f]{16}$/)
    expect(errSpy).not.toHaveBeenCalled()
  })

  it('swallows appendAuditEvent errors and logs the exact phrase plus structured allowlisted fields with matching requestId', async () => {
    const boom = new TypeError('patient Jane Doe guid=12345678-1234-1234-1234-1234567890ab')
    appendAuditEventMock.mockRejectedValueOnce(boom)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      appendNoahEsAuditFailOpen(fakeDataSource, {
        phrase: NOAH_ES_EVENT_AUDIT_FAILED_PHRASE,
        event: {
          action: 'noah_es.lifecycle.apply',
          actorUserId: null,
          actorOrgId: 17,
          effectiveOrgId: 17,
          resourceType: 'cdr_patient',
          resourceId: 304,
          details: {
            outcome: 'patient_deleted',
            eventId: '8821',
            patientName: 'Jane Doe',
            href: 'https://api.example.com/patients/abc',
            guid: '12345678-1234-1234-1234-1234567890ab',
          },
          ipAddress: '',
        },
        outcome: 'patient_deleted',
        noahEsEventId: '8821',
      }),
    ).resolves.toBeUndefined()

    const [, passedEvent] = appendAuditEventMock.mock.calls[0] as [
      DataSource,
      { details: Record<string, unknown> },
    ]
    const injectedRequestId = passedEvent.details.requestId

    expect(errSpy).toHaveBeenCalledTimes(1)
    const [loggedPhrase, loggedJson] = errSpy.mock.calls[0] as [string, string]
    expect(loggedPhrase).toBe(NOAH_ES_EVENT_AUDIT_FAILED_PHRASE)

    const parsed = JSON.parse(loggedJson) as Record<string, unknown>
    expect(parsed).toEqual({
      action: 'noah_es.lifecycle.apply',
      resourceType: 'cdr_patient',
      resourceId: 304,
      actorOrgId: 17,
      outcome: 'patient_deleted',
      noahEsEventId: '8821',
      requestId: injectedRequestId,
      errorName: 'TypeError',
    })
    expect(loggedJson).not.toContain('Jane Doe')
    expect(loggedJson).not.toContain('12345678-1234-1234-1234-1234567890ab')
    expect(loggedJson).not.toContain('https://')
    expect(loggedJson).not.toContain('patientName')
  })

  it('rejects free-form text, UUIDs, and non-token values at runtime', async () => {
    appendAuditEventMock.mockRejectedValueOnce({ name: 'bad error with spaces' })
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const invalidResourceType = ['unknown', 'type'].join('_')

    await appendNoahEsAuditFailOpen(fakeDataSource, {
      phrase: NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
      event: {
        action: 'free text patient name' as 'cdr_ingestion_run.finish',
        actorUserId: null,
        actorOrgId: 9,
        effectiveOrgId: 9,
        resourceType: invalidResourceType as 'cdr_ingestion_run',
        resourceId: 12,
        details: { runSlug: 'sensitive-slug' },
        ipAddress: '127.0.0.1',
      },
      outcome: 'bad outcome with spaces',
      noahEsEventId: '12345678-1234-1234-1234-1234567890ab',
    })

    const [loggedPhrase, loggedJson] = errSpy.mock.calls[0] as [string, string]
    expect(loggedPhrase).toBe(NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE)
    const parsed = JSON.parse(loggedJson) as Record<string, unknown>
    expect(parsed.action).toBe('invalid_action')
    expect(parsed.resourceType).toBe('invalid_resource_type')
    expect(parsed.outcome).toBe('invalid_outcome')
    expect(parsed.noahEsEventId).toBeNull()
    expect(parsed.errorName).toBe('Error')
    expect(loggedJson).not.toContain('sensitive-slug')
    expect(loggedJson).not.toContain('free text')
    expect(loggedJson).not.toContain('12345678')
  })

  it('accepts null noahEsEventId and null resourceId for harvest audit failures', async () => {
    appendAuditEventMock.mockRejectedValueOnce(new Error('db down'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    await appendNoahEsAuditFailOpen(fakeDataSource, {
      phrase: NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
      event: {
        action: 'cdr_ingestion_run.finish',
        actorUserId: 5,
        actorOrgId: 22,
        effectiveOrgId: 22,
        resourceType: 'cdr_ingestion_run',
        resourceId: null,
        details: { status: 'succeeded' },
        ipAddress: '127.0.0.1',
      },
      outcome: 'succeeded',
      noahEsEventId: null,
    })

    const [, loggedJson] = errSpy.mock.calls[0] as [string, string]
    const parsed = JSON.parse(loggedJson) as Record<string, unknown>
    expect(parsed.action).toBe('cdr_ingestion_run.finish')
    expect(parsed.resourceType).toBe('cdr_ingestion_run')
    expect(parsed.resourceId).toBeNull()
    expect(parsed.noahEsEventId).toBeNull()
    expect(parsed.outcome).toBe('succeeded')
    expect(parsed.errorName).toBe('Error')
  })
})
