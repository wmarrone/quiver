import { createHmac as hmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { noahEsEventPatientLookupSql } from '../noahEsEventPatientLookup'
import { selectRemsInNoahSession } from '../../bullseye/selectRemsInNoahSession'
import { scheduledWorkWeight } from '../../workQueue/scheduledWorkPayload'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../../cdr/adapters/noahEs/noahEsLimits'
import { capNoahEsPayload } from '../noahEsCapturePayload'
import {
  noahEsActionFetchUrl,
  noahEsActionSessionFromHref,
  noahEsAllowlistedEventHref,
  noahEsSelfHref,
} from '../noahEsEventHref'
import { NOAH_ES_SUBSCRIBED_EVENT_TYPES, noahEsEventHandlerKind } from '../noahEsEventConstants'
import { normalizeEvent } from '../NoahEsWebhookService'
import { noahEsWebhookSignatureMatches } from '../noahEsWebhookSignature'
import { noahEsSubscriptionBody, noahEsWebhookOriginIsPublicHttps } from '../noahEsSubscription'

const secret = 'event-secret'
const raw = Buffer.from('[{"EventType":"PatientCreated"}]')

describe('NOAH ES webhook increment', () => {
  it('accepts a base64 HMAC of the raw body and an optional sha256 prefix', () => {
    const digest = hmac('sha256', secret).update(raw).digest('base64')
    expect(noahEsWebhookSignatureMatches(raw, digest, secret)).toBe(true)
    expect(noahEsWebhookSignatureMatches(raw, `sha256=${digest}`, secret)).toBe(true)
    expect(noahEsWebhookSignatureMatches(raw, digest.slice(0, -1) + 'A', secret)).toBe(false)
    expect(noahEsWebhookSignatureMatches(raw, 'short', secret)).toBe(false)
  })

  it('prefers Rel self and reads the session from the action href', () => {
    const href = noahEsSelfHref([
      { Rel: 'selfLegacyId', Href: null },
      {
        Rel: 'self',
        Href: 'https://api.qa.eu.noah-es.com/tenant/api/Patients/p1/s1/action/a1',
      },
    ])
    expect(href).toContain('/action/a1')
    expect(noahEsActionSessionFromHref(href!)).toEqual({
      patientId: 'p1',
      sessionId: 's1',
      actionId: 'a1',
    })
    expect(noahEsActionSessionFromHref('https://api.example/Patients/p1')).toBeNull()
    expect(noahEsActionFetchUrl(href!)).toContain('dataFmt=500')
  })

  it('rejects an href on another host and keeps dataFmt when it is already set', () => {
    const allowed = noahEsAllowlistedEventHref(
      'https://api.qa.eu.noah-es.com/t/api/Patients/p/s/action/a',
      'https://api.qa.eu.noah-es.com',
      't',
    )
    expect(allowed?.host).toBe('api.qa.eu.noah-es.com')
    expect(
      noahEsAllowlistedEventHref(
        'https://evil.example/t/api/Patients/p',
        'https://api.qa.eu.noah-es.com',
        't',
      ),
    ).toBeNull()
    expect(
      noahEsActionFetchUrl('https://api.qa.eu.noah-es.com/t/api/Patients/p/s/action/a?dataFmt=100'),
    ).toContain('dataFmt=500')
    expect(
      noahEsActionFetchUrl('https://api.qa.eu.noah-es.com/t/api/Patients/p/s/action/a?dataFmt=100'),
    ).not.toContain('dataFmt=100')
    expect(
      noahEsActionFetchUrl(
        'https://api.qa.eu.noah-es.com/t/api/Patients/p/s/action/a?dataFmt=500',
        502,
      ),
    ).toContain('dataFmt=502')
  })

  it('normalizes HIMSA documented element shape and skips a row with no notification id', () => {
    const selfHref = 'https://api.example/tenant-a/api/Patients/patient-1'
    const rows = normalizeEvent({
      TenantId: 'tenant-a',
      NotificationEventId: 'notice-1',
      CorrelationId: 'corr-1',
      NotificationEventSubscriptionId: 'sub-1',
      TransmissionDate: '2026-10-04T12:00:00.0000000Z',
      EventType: 'PatientCreated',
      Event: {
        ResourceId: 'patient-1',
        EventDate: '2026-10-04T12:00:00.0000000Z',
        References: [
          { Rel: 'selfLegacyId', ResourceId: '1', Href: null },
          { Rel: 'self', ResourceId: 'patient-1', Href: selfHref },
        ],
      },
    })
    expect(rows).toEqual([
      {
        notificationEventId: 'notice-1',
        eventType: 'PatientCreated',
        resourceId: 'patient-1',
        href: selfHref,
        correlationId: 'corr-1',
        tenantId: 'tenant-a',
        transmissionAt: new Date('2026-10-04T12:00:00.000Z'),
        mergeSurvivorGuid: null,
        referenceIdsJson:
          '[{"rel":"selfLegacyId","resourceId":"1"},{"rel":"self","resourceId":"patient-1"}]',
      },
    ])

    const actionHref = '/tenant-a/api/Patients/p1/s1/action/a1'
    const action = normalizeEvent({
      TenantId: 'tenant-a',
      NotificationEventId: 'notice-action',
      CorrelationId: 'corr-action',
      NotificationEventSubscriptionId: 'sub-1',
      TransmissionDate: '2026-10-04T12:00:00.0000000Z',
      EventType: 'ActionUpdated',
      Event: {
        ResourceId: 'a1',
        EventDate: '2026-10-04T12:00:00.0000000Z',
        References: [
          { Rel: 'selfLegacyId', ResourceId: '1', Href: null },
          { Rel: 'self', ResourceId: 'a1', Href: actionHref },
        ],
      },
    })
    expect(action[0]?.href).toBe(actionHref)
    expect(action[0]?.resourceId).toBe('a1')

    const permissions = normalizeEvent({
      TenantId: 'tenant-a',
      NotificationEventId: 'notice-perm',
      CorrelationId: 'corr-perm',
      NotificationEventSubscriptionId: 'sub-1',
      TransmissionDate: '2026-10-04T12:00:00.0000000Z',
      EventType: 'AppPermissionsUpdated',
    })
    expect(permissions).toEqual([
      {
        notificationEventId: 'notice-perm',
        eventType: 'AppPermissionsUpdated',
        resourceId: null,
        href: null,
        correlationId: 'corr-perm',
        tenantId: 'tenant-a',
        transmissionAt: new Date('2026-10-04T12:00:00.000Z'),
        mergeSurvivorGuid: null,
        referenceIdsJson: null,
      },
    ])

    const camel = normalizeEvent({
      tenantId: 'tenant-a',
      notificationEventId: 'notice-camel',
      correlationId: 'corr-camel',
      eventType: 'PatientUpdated',
      event: {
        resourceId: 'patient-camel',
        references: [
          { rel: 'selfLegacyId', resourceId: '1', href: null },
          { rel: 'self', resourceId: 'patient-camel', href: 'https://api.example/camel' },
        ],
      },
    })
    expect(camel[0]?.href).toBe('https://api.example/camel')
    expect(camel[0]?.resourceId).toBe('patient-camel')

    const fallback = normalizeEvent({
      EventType: 'PatientUpdated',
      NotificationEventId: 'notice-flat',
      ResourceId: 'patient-flat',
      TenantId: 'tenant-a',
      References: [{ Rel: 'self', Href: 'https://api.example/flat' }],
    })
    expect(fallback[0]?.href).toBe('https://api.example/flat')
    expect(fallback[0]?.resourceId).toBe('patient-flat')

    const nestedWins = normalizeEvent({
      EventType: 'PatientCreated',
      NotificationEventId: 'notice-nested',
      ResourceId: 'top-level',
      References: [{ Rel: 'self', Href: 'https://api.example/top' }],
      Event: {
        ResourceId: 'nested',
        References: [
          { Rel: 'selfLegacyId', ResourceId: '1', Href: null },
          { Rel: 'self', Href: 'https://api.example/nested' },
        ],
      },
    })
    expect(nestedWins[0]?.resourceId).toBe('nested')
    expect(nestedWins[0]?.href).toBe('https://api.example/nested')

    expect(normalizeEvent({ EventType: 'PatientCreated' })).toEqual([])
  })

  it('looks up patients by guid or birth date, not the whole practice', () => {
    const sql = noahEsEventPatientLookupSql()
    expect(sql).toContain('noah_patient_guid = ?')
    expect(sql).toContain('date_of_birth = ?')
    expect(sql).toContain('LOWER(TRIM(family_name))')
    expect(sql).not.toContain('OR ? IS NULL')
    expect(sql).not.toMatch(/WHERE org_id = \?\s*$/)
  })

  it('does not load the practice index, call persistAction, or move a KB measure', () => {
    const drain = readFileSync(path.join(__dirname, '../noahEsEventDrain.ts'), 'utf8')
    expect(drain).not.toMatch(/persistAction\(/)
    expect(drain).not.toContain('pickKbMeasureToMove')
    expect(drain).not.toContain('.load(')
    expect(drain).toContain('loadNoahEsEventPatients')
    expect(drain).toContain('moveKbMeasure: false')
  })

  it('records omitted paths on the capture write and supersedes only after projection', () => {
    const huge = 'x'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES + 1)
    const capped = capNoahEsPayload({ note: huge, keep: 'ok' })
    expect(capped.omittedPaths.length).toBeGreaterThan(0)
    expect(capped.value).toMatchObject({ note: null, keep: 'ok' })
    const writer = readFileSync(path.join(__dirname, '../noahEsActionWrite.ts'), 'utf8')
    expect(writer).toContain('omittedPaths: capped.omittedPaths')
    const projectAt = writer.indexOf('projectNoahEsStoredAction')
    const supersedeAt = writer.indexOf('supersedePriorNoahEsCaptures')
    expect(projectAt).toBeGreaterThan(0)
    expect(supersedeAt).toBeGreaterThan(projectAt)
  })

  it('groups real-ear curves by the session column and does not read a capture', () => {
    const selected = { slug: 'a', ehrSessionId: 's1', data: { ear: 'L' } }
    const sibling = { slug: 'b', ehrSessionId: 's2', data: { ear: 'R', rawWouldSay: 's1' } }
    const same = { slug: 'c', ehrSessionId: 's1', data: { ear: 'R' } }
    expect(selectRemsInNoahSession(selected, [selected, sibling, same])).toEqual([same])
    const bullseye = readFileSync(
      path.join(__dirname, '../../bullseye/bullseyeComputeLoad.ts'),
      'utf8',
    )
    const asi = readFileSync(
      path.join(__dirname, '../../arrowSpeechIndex/asiComputeLoad.ts'),
      'utf8',
    )
    expect(bullseye).not.toContain('noahSessionIdFromCapturePayload')
    expect(asi).not.toContain('noahSessionIdFromCapturePayload')
    expect(bullseye).not.toContain('CdrSourceCapture')
    expect(asi).not.toContain('CdrSourceCapture')
  })

  it('treats catch-up as light and skips registration on a local origin', () => {
    expect(scheduledWorkWeight('noah_es.drain_events')).toBe('light')
    expect(noahEsWebhookOriginIsPublicHttps('http://localhost:3000/webhooks/noah-es/abc')).toBe(
      false,
    )
    expect(noahEsWebhookOriginIsPublicHttps('https://api.example/webhooks/noah-es/abc')).toBe(true)
  })

  it('builds the subscription body HIMSA documents in CreateEventSubscriptionRequest', () => {
    const body = noahEsSubscriptionBody(
      'quiver-abc',
      'https://api.example/webhooks/noah-es/abc',
      secret,
    )
    expect(Object.keys(body).sort()).toEqual(
      [
        'eventNotificationEndpointUrl',
        'eventNotificationSecret',
        'eventSubscriptions',
        'maxEventsPerWebhookRequest',
        'name',
        'webhookVersion',
      ].sort(),
    )
    expect(body.name).toBe('quiver-abc')
    expect(body.webhookVersion).toBe('V2')
    expect(body.eventSubscriptions).toEqual([
      { type: 'PatientCreated', eventApi: true, rtmApi: false },
      { type: 'PatientUpdated', eventApi: true, rtmApi: false },
      { type: 'PatientDeleted', eventApi: true, rtmApi: false },
      { type: 'PatientMerged', eventApi: true, rtmApi: false },
      { type: 'ActionCreated', eventApi: true, rtmApi: false },
      { type: 'ActionUpdated', eventApi: true, rtmApi: false },
      { type: 'ActionDeleted', eventApi: true, rtmApi: false },
      { type: 'AppPermissionsUpdated', eventApi: true, rtmApi: false },
    ])
    expect(JSON.stringify(body.eventSubscriptions)).not.toContain('PatientFieldRequirementsUpdated')
  })

  it('subscribes only to names in the HIMSA EventSubscriptionType enum', () => {
    const himsaEnum = new Set([
      'PatientCreated',
      'PatientUpdated',
      'PatientDeleted',
      'PatientMerged',
      'ActionCreated',
      'ActionUpdated',
      'ActionDeleted',
      'AppPermissionsUpdated',
    ])
    for (const type of NOAH_ES_SUBSCRIBED_EVENT_TYPES) {
      expect(himsaEnum.has(type)).toBe(true)
    }
    expect(NOAH_ES_SUBSCRIBED_EVENT_TYPES).toContain('PatientDeleted')
    expect(NOAH_ES_SUBSCRIBED_EVENT_TYPES).toContain('PatientMerged')
    expect(NOAH_ES_SUBSCRIBED_EVENT_TYPES).toContain('ActionDeleted')
    expect(NOAH_ES_SUBSCRIBED_EVENT_TYPES).not.toContain('PatientFieldRequirementsUpdated')
    expect(noahEsEventHandlerKind('PatientUpdated')).toBe('patient')
    expect(noahEsEventHandlerKind('PatientDataChanged')).toBe('ignored')
  })
})
