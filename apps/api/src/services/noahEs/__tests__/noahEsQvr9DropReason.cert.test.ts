import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { NoahEsConnection } from '../../../entities/NoahEsConnection'
import { NOAH_ES_EVENT_FIELD_LIMITS } from '../noahEsEventConstants'
import { NoahEsWebhookService } from '../NoahEsWebhookService'

const secret = 'event-secret'
const marker = 'drop-marker-qvr9'

function signed(raw: Buffer): string {
  return createHmac('sha256', secret).update(raw).digest('base64')
}

function connection(): NoahEsConnection {
  return Object.assign(new NoahEsConnection(), {
    id: 7,
    slug: 'conn-slug',
    orgId: 4,
    operatorStatus: 'connected_full',
    deactivatedAt: null,
    eventNotificationSecretCiphertext: 'cipher',
  })
}

function serviceFor(row: NoahEsConnection | null) {
  const dataSource = {
    getRepository: () => ({
      findOne: async () => row,
      update: async () => undefined,
    }),
    query: vi.fn(async () => []),
  }
  const service = new NoahEsWebhookService({
    dataSource: dataSource as unknown as DataSource,
    store: { consumeRate: async () => true } as never,
    cipher: { decrypt: async () => secret, encrypt: async () => '' },
    webhookMaxPerConnectionHour: async () => 300,
  })
  return { service, dataSource }
}

function loggedText(error: { mock: { calls: unknown[][] } }): string {
  return error.mock.calls.map((call) => call.map((part) => String(part)).join(' ')).join('\n')
}

describe('NOAH ES webhook drop reasons', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('logs a reason code for a missing id and an over-length field, and not the notice', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { service } = serviceFor(connection())
    const limits = NOAH_ES_EVENT_FIELD_LIMITS
    const longId = `${marker}-${'n'.repeat(limits.notificationEventId)}`
    const href = `https://${marker}.example/notice`
    const raw = Buffer.from(
      JSON.stringify([
        { EventType: `${marker}-created` },
        {
          NotificationEventId: longId,
          EventType: 'PatientCreated',
          TenantId: marker,
          Event: { ResourceId: marker, Href: href },
        },
        {
          NotificationEventId: 'fit-type',
          EventType: 'T'.repeat(limits.eventType + 1),
        },
        {
          NotificationEventId: 'fit-resource',
          EventType: 'PatientCreated',
          Event: { ResourceId: 'R'.repeat(limits.resourceId + 1) },
        },
        {
          NotificationEventId: 'fit-href',
          EventType: 'PatientCreated',
          Event: {
            References: [{ Rel: 'self', Href: `https://example.test/${'h'.repeat(limits.href)}` }],
          },
        },
        {
          NotificationEventId: 'fit-correlation',
          EventType: 'PatientCreated',
          CorrelationId: 'C'.repeat(limits.correlationId + 1),
        },
        {
          NotificationEventId: 'fit-tenant',
          EventType: 'PatientCreated',
          TenantId: 'N'.repeat(limits.tenantId + 1),
        },
      ]),
    )
    const result = await service.receive({
      ip: '203.0.113.50',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(result).toEqual({ status: 200, accepted: 0 })
    const text = loggedText(error)
    expect(text).toContain('reason=missing_id_or_type')
    expect(text).toContain('reason=over_length')
    expect(text).not.toContain(marker)
    expect(text).not.toContain(longId)
    expect(text).not.toContain(href)
    expect(text).not.toContain('T'.repeat(20))
    expect(text).not.toContain('R'.repeat(20))
    expect(text).not.toContain('h'.repeat(20))
    expect(text).not.toContain('C'.repeat(20))
    expect(text).not.toContain('N'.repeat(20))
    const onlyMissing = Buffer.from(JSON.stringify([{ EventType: 'PatientCreated' }]))
    expect(
      (
        await service.receive({
          ip: '203.0.113.50',
          connectionSlug: 'conn-slug',
          contentType: 'application/json',
          rawBody: onlyMissing,
          signatureHeader: signed(onlyMissing),
        })
      ).status,
    ).toBe(200)
    expect(
      await service.challenge({
        ip: '203.0.113.54',
        connectionSlug: 'conn-slug',
        challenge: '',
      }),
    ).toEqual({ status: 400 })
  })

  it('stays 401 for an unsigned body and does not log a drop', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { service, dataSource } = serviceFor(connection())
    const raw = Buffer.from(
      JSON.stringify([{ EventType: 'PatientCreated', NotificationEventId: marker }]),
    )
    const result = await service.receive({
      ip: '203.0.113.51',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: 'not-the-signature',
    })
    expect(result).toEqual({ status: 401 })
    expect(dataSource.query).not.toHaveBeenCalled()
    const text = loggedText(error)
    expect(text).not.toContain('reason=missing_id_or_type')
    expect(text).not.toContain('reason=over_length')
    expect(text).not.toContain('[noah-es] webhook dropped')
    expect(text).not.toContain('[noah-es] webhook skipped')
  })

  it('does not log a drop when the secret will not decrypt or the body is not JSON', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const broken = new NoahEsWebhookService({
      dataSource: {
        getRepository: () => ({
          findOne: async () => connection(),
          update: async () => undefined,
        }),
        query: async () => [],
      } as unknown as DataSource,
      store: { consumeRate: async () => true } as never,
      cipher: {
        decrypt: async () => {
          throw new Error('decrypt failed')
        },
        encrypt: async () => '',
      },
      webhookMaxPerConnectionHour: async () => 300,
    })
    const raw = Buffer.from('[]')
    expect(
      await broken.receive({
        ip: '203.0.113.52',
        connectionSlug: 'conn-slug',
        contentType: 'application/json',
        rawBody: raw,
        signatureHeader: signed(raw),
      }),
    ).toEqual({ status: 401 })
    const { service } = serviceFor(connection())
    const bad = Buffer.from('{')
    expect(
      await service.receive({
        ip: '203.0.113.53',
        connectionSlug: 'conn-slug',
        contentType: 'application/json',
        rawBody: bad,
        signatureHeader: signed(bad),
      }),
    ).toEqual({ status: 400 })
    const text = loggedText(error)
    expect(text).not.toContain('reason=missing_id_or_type')
    expect(text).not.toContain('reason=over_length')
  })
})
