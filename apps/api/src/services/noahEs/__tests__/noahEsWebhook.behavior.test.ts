import { createHmac as hmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import { CdrPatient } from '../../../entities/CdrPatient'
import { NoahEsConnection } from '../../../entities/NoahEsConnection'
import { NoahKbExportPatientResolver } from '../../../cdr/adapters/suno/noahKbExportPatientResolve'
import { supersedePriorNoahEsCaptures, upsertCdrSourceCapture } from '../../cdr/CdrCaptureUpsert'
import { NoahEsApiClient, NoahEsUpstreamError, type NoahEsApiClientPort } from '../NoahEsApiClient'
import { NoahEsHarvestService } from '../NoahEsHarvestService'
import { createNoahEsWebhookRouter } from '../../../routes/noahEsWebhook'
import { NoahEsWebhookService } from '../NoahEsWebhookService'
import { NOAH_ES_CAPTURE_STRING_CAP_BYTES } from '../../../cdr/adapters/noahEs/noahEsLimits'
import { capNoahEsPayload } from '../noahEsCapturePayload'
import {
  deleteExpiredNoahEsEchoes,
  reclaimRunningNoahEsEvents,
  reclaimStaleNoahEsEvents,
} from '../noahEsEventDrain'
import { prepareNoahEsEventCatchUp } from '../noahEsEventCatchUp'
import { syncNoahEsEventSubscription } from '../noahEsSubscription'
import type { NoahEsStore } from '../noahEsStore'
import { emptyNoahEsHarvestCounts } from '../noahEsHarvestLoop'
import type { Org } from '../../../entities/Org'
import type { CdrIngestionRun } from '../../../entities/CdrIngestionRun'

const secret = 'event-secret'

function signed(raw: Buffer, value = secret): string {
  return hmac('sha256', value).update(raw).digest('base64')
}

function connection(overrides: Partial<NoahEsConnection> = {}): NoahEsConnection {
  return Object.assign(new NoahEsConnection(), {
    id: 7,
    slug: 'conn-slug',
    orgId: 4,
    operatorStatus: 'connected_full',
    deactivatedAt: null,
    eventNotificationSecretCiphertext: 'cipher',
    tenantId: 'tenant-a',
    apiBaseUrl: 'https://api.qa.eu.noah-es.com',
    ...overrides,
  })
}

function webhookHarness(row: NoahEsConnection | null) {
  const queries: string[] = []
  const updates: unknown[] = []
  const repo = {
    findOne: vi.fn(async () => row),
    update: vi.fn(async (_where: unknown, patch: unknown) => {
      updates.push(patch)
    }),
  }
  const dataSource = {
    getRepository: () => repo,
    query: vi.fn(async (sql: string) => {
      queries.push(sql)
      return { affectedRows: 1 }
    }),
  }
  const store = { consumeRate: vi.fn(async () => true) }
  const cipher = {
    decrypt: vi.fn(async () => secret),
    encrypt: vi.fn(),
  }
  const service = new NoahEsWebhookService({
    dataSource: dataSource as unknown as DataSource,
    store: store as never,
    cipher,
    webhookMaxPerConnectionHour: async () => 300,
  })
  return { service, queries, updates, store, cipher, dataSource }
}

describe('NOAH ES webhook receiver', () => {
  it('returns the same empty 401 for an unknown slug and a bad signature', async () => {
    const unknown = webhookHarness(null)
    const bad = webhookHarness(connection())
    const raw = Buffer.from('[]')
    const unknownResult = await unknown.service.receive({
      ip: '203.0.113.8',
      connectionSlug: 'missing',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    const badResult = await bad.service.receive({
      ip: '203.0.113.8',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: 'not-the-signature',
    })
    expect(unknownResult).toEqual({ status: 401 })
    expect(badResult).toEqual({ status: 401 })
    expect(unknown.queries).toEqual([])
    expect(bad.queries).toEqual([])

    const app = express()
    app.use(
      '/webhooks/noah-es',
      createNoahEsWebhookRouter({
        webhooks: {
          challenge: async () => ({ status: 400 }),
          receive: async (input: { signatureHeader?: string }) =>
            input.signatureHeader === 'good' ? { status: 200, accepted: 0 } : { status: 401 },
        } as never,
        kick: () => {
          throw new Error('kick')
        },
      }),
    )
    const missing = await request(app)
      .post('/webhooks/noah-es/missing')
      .set('content-type', 'application/json')
      .set('x-hub-signature', 'bad')
      .send('[]')
    const forged = await request(app)
      .post('/webhooks/noah-es/conn-slug')
      .set('content-type', 'application/json')
      .set('x-hub-signature', 'also-bad')
      .send('[]')
    expect(missing.status).toBe(401)
    expect(forged.status).toBe(401)
    expect(missing.text).toBe('')
    expect(forged.text).toBe(missing.text)
  })

  it('answers the challenge only for a known slug, and 503 when the lookup throws', async () => {
    const known = webhookHarness(connection())
    const echo = await known.service.challenge({
      ip: '203.0.113.20',
      connectionSlug: 'conn-slug',
      challenge: 'abc',
    })
    expect(echo).toEqual({ status: 200, body: 'abc' })
    const unknown = webhookHarness(null)
    const denied = await unknown.service.challenge({
      ip: '203.0.113.21',
      connectionSlug: 'missing',
      challenge: 'abc',
    })
    expect(denied).toEqual({ status: 401 })
    const long = await known.service.challenge({
      ip: '203.0.113.22',
      connectionSlug: 'conn-slug',
      challenge: 'x'.repeat(257),
    })
    expect(long).toEqual({ status: 400 })

    const app = express()
    app.use(
      '/webhooks/noah-es',
      createNoahEsWebhookRouter({
        webhooks: {
          challenge: async (input: { ip: string; connectionSlug: string; challenge: string }) =>
            input.connectionSlug === 'conn-slug'
              ? known.service.challenge(input)
              : { status: 401 as const },
          receive: known.service.receive.bind(known.service),
        } as never,
        kick: () => undefined,
      }),
    )
    const ok = await request(app).get('/webhooks/noah-es/conn-slug').query({ challenge: 'abc' })
    expect(ok.status).toBe(200)
    expect(ok.text).toBe('abc')
    expect(ok.headers['content-type']).toContain('text/plain')
    expect(ok.headers['x-content-type-options']).toBe('nosniff')
    expect(ok.headers['content-security-policy']).toContain("default-src 'none'")

    const hidden = await request(app).get('/webhooks/noah-es/missing').query({ challenge: 'abc' })
    expect(hidden.status).toBe(401)
    expect(hidden.text).toBe('')

    const tooLong = await request(app)
      .get('/webhooks/noah-es/conn-slug')
      .query({ challenge: 'x'.repeat(257) })
    expect(tooLong.status).toBe(400)

    const other = await request(app).put('/webhooks/noah-es/conn-slug')
    expect(other.status).toBe(401)
    expect(other.text).toBe('')
  })

  it('returns 503 when the connection lookup throws, and writes nothing for 415 or a non-array', async () => {
    const broken = webhookHarness(connection())
    broken.dataSource.getRepository().findOne.mockRejectedValueOnce(new Error('db'))
    const app = express()
    app.use(
      '/webhooks/noah-es',
      createNoahEsWebhookRouter({
        webhooks: broken.service,
        kick: () => undefined,
      }),
    )
    const raw = Buffer.from(
      JSON.stringify([{ EventType: 'PatientCreated', NotificationEventId: 'n1' }]),
    )
    const down = await request(app)
      .post('/webhooks/noah-es/conn-slug')
      .set('content-type', 'application/json')
      .set('x-hub-signature', signed(raw))
      .send(raw)
    expect(down.status).toBe(503)
    expect(broken.queries).toEqual([])

    const typed = webhookHarness(connection())
    const notJson = await typed.service.receive({
      ip: '203.0.113.30',
      connectionSlug: 'conn-slug',
      contentType: 'text/plain',
      rawBody: Buffer.from('[]'),
      signatureHeader: signed(Buffer.from('[]')),
    })
    expect(notJson).toEqual({ status: 415 })
    expect(typed.queries).toEqual([])

    const body = Buffer.from('{"EventType":"PatientCreated"}')
    const notArray = await typed.service.receive({
      ip: '203.0.113.31',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: body,
      signatureHeader: signed(body),
    })
    expect(notArray).toEqual({ status: 400 })
    expect(typed.queries).toEqual([])
  })

  it('limits by IP before it looks up the slug', async () => {
    const harness = webhookHarness(connection())
    harness.store.consumeRate.mockResolvedValueOnce(false)
    const raw = Buffer.from('[]')
    const result = await harness.service.receive({
      ip: '203.0.113.9',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(result).toEqual({ status: 429 })
    expect(harness.store.consumeRate).toHaveBeenCalledWith(
      'noah-es-webhook-ip:203.0.113.9',
      expect.any(Number),
      expect.any(Number),
    )
    expect(harness.dataSource.getRepository().findOne).not.toHaveBeenCalled()
  })

  it('inserts one row for a repeated notification id and returns 200 both times', async () => {
    const harness = webhookHarness(connection())
    const seen = new Set<string>()
    harness.dataSource.query.mockImplementation((async (sql: string, params: unknown[] = []) => {
      harness.queries.push(sql)
      if (sql.includes('SELECT notification_event_id')) {
        const id = String(params[1])
        return seen.has(id) ? [{ notificationEventId: id }] : []
      }
      if (sql.includes('INSERT INTO noah_es_event')) {
        seen.add(String(params[1]))
        return { affectedRows: 0 }
      }
      return { affectedRows: 1 }
    }) as never)
    const raw = Buffer.from(
      JSON.stringify([{ EventType: 'PatientCreated', NotificationEventId: 'n1' }]),
    )
    const first = await harness.service.receive({
      ip: '203.0.113.10',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    const second = await harness.service.receive({
      ip: '203.0.113.10',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(first).toEqual({ status: 200, accepted: 1 })
    expect(second).toEqual({ status: 200, accepted: 0 })
    const inserts = harness.queries.filter((sql) => sql.includes('INSERT INTO noah_es_event'))
    expect(inserts).toHaveLength(2)
    expect(inserts.every((sql) => sql.includes('ON DUPLICATE KEY UPDATE id = id'))).toBe(true)
  })

  it('returns an empty 401 for a bad signature on PatientDeleted and inserts nothing', async () => {
    const harness = webhookHarness(connection())
    const raw = Buffer.from(
      JSON.stringify([
        {
          EventType: 'PatientDeleted',
          NotificationEventId: 'del-1',
          TenantId: 'tenant-a',
          Event: { ResourceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' },
        },
      ]),
    )
    const result = await harness.service.receive({
      ip: '203.0.113.40',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: 'not-the-signature',
    })
    expect(result).toEqual({ status: 401 })
    expect(harness.queries).toEqual([])
  })

  it('stores transmission_at only for a Z or offset timestamp', async () => {
    const harness = webhookHarness(connection())
    const inserted: unknown[][] = []
    harness.dataSource.query.mockImplementation((async (sql: string, params: unknown[] = []) => {
      harness.queries.push(sql)
      if (sql.includes('INSERT INTO noah_es_event')) inserted.push(params)
      if (sql.includes('SELECT notification_event_id')) return []
      return { affectedRows: 1 }
    }) as never)
    const zoned = Buffer.from(
      JSON.stringify([
        {
          EventType: 'PatientDeleted',
          NotificationEventId: 'del-z',
          TenantId: 'tenant-a',
          TransmissionDate: '2026-10-04T12:00:00.0000000Z',
          Event: { ResourceId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' },
        },
      ]),
    )
    const bare = Buffer.from(
      JSON.stringify([
        {
          EventType: 'PatientDeleted',
          NotificationEventId: 'del-bare',
          TenantId: 'tenant-a',
          TransmissionDate: '2026-10-04T12:00:00',
          Event: { ResourceId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' },
        },
      ]),
    )
    expect(
      (
        await harness.service.receive({
          ip: '203.0.113.41',
          connectionSlug: 'conn-slug',
          contentType: 'application/json',
          rawBody: zoned,
          signatureHeader: signed(zoned),
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await harness.service.receive({
          ip: '203.0.113.41',
          connectionSlug: 'conn-slug',
          contentType: 'application/json',
          rawBody: bare,
          signatureHeader: signed(bare),
        })
      ).status,
    ).toBe(200)
    expect(inserted[0]?.[10]).toBeInstanceOf(Date)
    expect(inserted[1]?.[10]).toBeNull()
  })

  it('returns 503 when the insert fails and does not claim a 200', async () => {
    const harness = webhookHarness(connection())
    harness.dataSource.query.mockRejectedValueOnce(new Error('db'))
    const raw = Buffer.from(
      JSON.stringify([{ EventType: 'ActionCreated', NotificationEventId: 'n2' }]),
    )
    const result = await harness.service.receive({
      ip: '203.0.113.11',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(result).toEqual({ status: 503 })
  })

  it('accepts a valid signature for a deactivated connection and inserts nothing', async () => {
    const harness = webhookHarness(connection({ deactivatedAt: new Date('2026-01-01') }))
    const raw = Buffer.from(
      JSON.stringify([{ EventType: 'PatientCreated', NotificationEventId: 'n3' }]),
    )
    const result = await harness.service.receive({
      ip: '203.0.113.12',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(result).toEqual({ status: 200, accepted: 0 })
    expect(harness.queries).toEqual([])
  })

  it('inserts the Rel self href and Event.ResourceId from a documented V2 delivery', async () => {
    const harness = webhookHarness(connection())
    const inserted: unknown[][] = []
    harness.dataSource.query.mockImplementation((async (sql: string, params: unknown[] = []) => {
      harness.queries.push(sql)
      if (sql.includes('INSERT INTO noah_es_event')) inserted.push(params)
      if (sql.includes('SELECT notification_event_id')) return []
      return { affectedRows: 1 }
    }) as never)
    const selfHref = 'https://api.qa.eu.noah-es.com/tenant-a/api/Patients/patient-1'
    const raw = Buffer.from(
      JSON.stringify([
        {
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
        },
      ]),
    )
    const result = await harness.service.receive({
      ip: '203.0.113.40',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(result).toEqual({ status: 200, accepted: 1 })
    expect(inserted).toHaveLength(1)
    expect(inserted[0]?.[6]).toBe('patient-1')
    expect(inserted[0]?.[7]).toBe(selfHref)
    expect(inserted[0]?.[6]).not.toBeNull()
    expect(inserted[0]?.[7]).not.toBeNull()
    expect(inserted[0]?.[6]).not.toBe('1')
  })

  it('advances last_event_received_at when a delivery is accepted', async () => {
    const harness = webhookHarness(connection())
    const raw = Buffer.from(
      JSON.stringify([{ EventType: 'PatientCreated', NotificationEventId: 'n4' }]),
    )
    await harness.service.receive({
      ip: '203.0.113.13',
      connectionSlug: 'conn-slug',
      contentType: 'application/json',
      rawBody: raw,
      signatureHeader: signed(raw),
    })
    expect(harness.updates[0]).toMatchObject({ lastEventReceivedAt: expect.any(Date) })
  })

  it('is mounted outside /api and reads the JSON body as raw bytes', async () => {
    const bodies: Buffer[] = []
    const app = express()
    app.use(
      '/webhooks/noah-es',
      createNoahEsWebhookRouter({
        webhooks: {
          challenge: async () => ({ status: 401 as const }),
          receive: async (input: { rawBody: Buffer }) => {
            bodies.push(input.rawBody)
            return { status: 401 as const }
          },
        } as never,
        kick: () => undefined,
      }),
    )
    app.use(express.json())
    app.use('/api', (_req, res) => {
      res.status(404).json({ reached: 'api' })
    })
    const missed = await request(app)
      .post('/api/webhooks/noah-es/x')
      .set('content-type', 'application/json')
      .send({ EventType: 'PatientCreated' })
    expect(missed.status).toBe(404)
    expect(missed.body).toEqual({ reached: 'api' })
    expect(bodies).toEqual([])

    const raw = '[{"EventType":"PatientCreated"}]'
    const delivered = await request(app)
      .post('/webhooks/noah-es/x')
      .set('content-type', 'application/json')
      .send(raw)
    expect(delivered.status).toBe(401)
    expect(bodies).toHaveLength(1)
    expect(Buffer.isBuffer(bodies[0])).toBe(true)
    expect(bodies[0]?.toString('utf8')).toBe(raw)

    const source = readFileSync(path.join(__dirname, '../../../app.ts'), 'utf8')
    const mount = source.indexOf("'/webhooks/noah-es'")
    const json = source.indexOf('app.use(express.json())')
    const api = source.indexOf("app.use('/api'")
    expect(mount).toBeGreaterThan(0)
    expect(mount).toBeLessThan(json)
    expect(json).toBeLessThan(api)
    expect(source).not.toContain("app.use('/api/webhooks")
  })
})

describe('subscription registration', () => {
  const previous = process.env.API_PUBLIC_BASE_URL
  const previousTarget = process.env.HIMSA_NOAH_ES_TARGET
  beforeEach(() => {
    process.env.API_PUBLIC_BASE_URL = 'https://api.example'
    process.env.HIMSA_NOAH_ES_TARGET = 'qa'
  })
  afterEach(() => {
    if (previous == null) delete process.env.API_PUBLIC_BASE_URL
    else process.env.API_PUBLIC_BASE_URL = previous
    if (previousTarget == null) delete process.env.HIMSA_NOAH_ES_TARGET
    else process.env.HIMSA_NOAH_ES_TARGET = previousTarget
  })

  it('still finishes when the subscription POST fails', async () => {
    process.env.API_PUBLIC_BASE_URL = 'https://api.example'
    const row = connection({
      eventNotificationSecretCiphertext: 'cipher',
      eventSubscriptionState: 'not_registered',
      eventSubscriptionId: null,
      eventSubscriptionEndpointUrl: null,
    })
    const saveConnection = vi.fn(async () => undefined)
    await expect(
      syncNoahEsEventSubscription({
        connection: row,
        apiBaseUrl: 'https://api.qa.eu.noah-es.com',
        store: { saveConnection } as unknown as NoahEsStore,
        cipher: { decrypt: async () => secret, encrypt: async () => 'cipher' },
        api: {
          upsertEventSubscription: async () => {
            throw new NoahEsUpstreamError(500)
          },
        } as unknown as NoahEsApiClientPort,
      }),
    ).resolves.toBeUndefined()
    expect(row.eventSubscriptionState).toBe('failed')
    expect(saveConnection).toHaveBeenCalled()
  })

  it('posts a new subscription when the saved id is gone', async () => {
    process.env.API_PUBLIC_BASE_URL = 'https://api.example'
    const row = connection({
      eventNotificationSecretCiphertext: 'cipher',
      eventSubscriptionState: 'active',
      eventSubscriptionId: 'gone',
      eventSubscriptionEndpointUrl: 'https://api.example/webhooks/noah-es/conn-slug',
      eventSubscriptionEventsHash: 'stale',
    })
    const posts: Array<string | null> = []
    await syncNoahEsEventSubscription({
      connection: row,
      apiBaseUrl: 'https://api.qa.eu.noah-es.com',
      store: { saveConnection: async () => undefined } as unknown as NoahEsStore,
      cipher: { decrypt: async () => secret, encrypt: async () => 'cipher' },
      api: {
        upsertEventSubscription: async (input: { subscriptionId: string | null }) => {
          posts.push(input.subscriptionId)
          if (input.subscriptionId != null) throw new NoahEsUpstreamError(404)
          return { subscriptionId: 'new-id', endpointUrl: null }
        },
      } as unknown as NoahEsApiClientPort,
    })
    expect(posts).toEqual(['gone', null])
    expect(row.eventSubscriptionId).toBe('new-id')
    expect(row.eventSubscriptionState).toBe('active')
  })

  it('makes no HIMSA call when the US target has event subscriptions off', async () => {
    process.env.HIMSA_NOAH_ES_TARGET = 'us'
    const row = connection({
      eventSubscriptionState: 'not_registered',
      eventSubscriptionId: null,
      eventSubscriptionEndpointUrl: null,
    })
    const upsert = vi.fn()
    const saveConnection = vi.fn(async () => undefined)
    await syncNoahEsEventSubscription({
      connection: row,
      apiBaseUrl: 'https://api.us.noah-es.com',
      store: { saveConnection } as unknown as NoahEsStore,
      cipher: { decrypt: async () => secret, encrypt: async () => 'cipher' },
      api: { upsertEventSubscription: upsert } as unknown as NoahEsApiClientPort,
    })
    expect(upsert).not.toHaveBeenCalled()
    expect(saveConnection).not.toHaveBeenCalled()
    expect(row.eventSubscriptionState).toBe('not_registered')
  })
})

describe('capture retention and patient matching', () => {
  it('records a dropped string path and records nothing when nothing was dropped', () => {
    const huge = 'x'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES + 1)
    const dropped = capNoahEsPayload({ note: huge, keep: 'ok' })
    expect(dropped.omittedPaths).toEqual(['note'])
    expect(dropped.value).toMatchObject({ note: null, keep: 'ok' })
    const kept = capNoahEsPayload({ keep: 'ok' })
    expect(kept.omittedPaths).toEqual([])
  })

  it('writes omitted paths only when a string was dropped, and bumps seen_count on a repeat', async () => {
    const sql: string[] = []
    const params: unknown[][] = []
    const manager = {
      query: vi.fn(async (text: string, values: unknown[]) => {
        sql.push(text)
        params.push(values)
        return { affectedRows: 2 }
      }),
      getRepository: () => ({
        findOne: async () => ({ id: 'existing' }),
      }),
    }
    await upsertCdrSourceCapture(manager as unknown as EntityManager, {
      orgId: 4,
      ehrSystem: 5,
      ehrRecordKind: 'patient',
      ehrRecordId: 'chart',
      payloadHash: 'abc',
      hashVersion: 1,
      rawPayload: { keep: 'ok' },
      omittedPaths: [],
      runId: 'run-1',
    })
    expect(sql[0]).toContain('seen_count = seen_count + 1')
    expect(sql[0]).not.toContain('raw_payload = VALUES(raw_payload)')
    expect(params[0]).toContain(null)

    await upsertCdrSourceCapture(manager as unknown as EntityManager, {
      orgId: 4,
      ehrSystem: 5,
      ehrRecordKind: 'patient',
      ehrRecordId: 'chart',
      payloadHash: 'def',
      hashVersion: 1,
      rawPayload: { note: null },
      omittedPaths: ['note'],
      runId: 'run-1',
    })
    expect(params[1]).toContain(JSON.stringify(['note']))

    await upsertCdrSourceCapture(manager as unknown as EntityManager, {
      orgId: 4,
      ehrSystem: 5,
      ehrRecordKind: 'patient_action',
      ehrRecordId: 'action-a',
      payloadHash: 'abc',
      hashVersion: 1,
      rawPayload: { keep: 'a-again' },
      omittedPaths: [],
      runId: 'run-3',
      restoreCurrentPayload: true,
    })
    expect(sql[2]).toContain('raw_payload = VALUES(raw_payload)')
    expect(sql[2]).toContain('superseded_at = NULL')
  })

  it('nulls only prior NOAH ES payloads for the same record', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = []
    const manager = {
      query: vi.fn(async (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
      }),
    }
    await supersedePriorNoahEsCaptures(manager as unknown as EntityManager, {
      orgId: 4,
      ehrSystem: 5,
      ehrRecordKind: 'patient',
      ehrRecordId: 'chart',
      keepCaptureId: '9',
    })
    expect(calls[0]?.sql).toContain('raw_payload = NULL')
    expect(calls[0]?.sql).toContain('superseded_at IS NULL')
    expect(calls[0]?.sql).not.toContain('payload_hash')
    expect(calls[0]?.params).toEqual([4, 5, 'patient', 'chart', '9'])
  })

  it('stamps one name-and-birth-date match and creates nothing when two match', async () => {
    const guid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const chart = {
      patientId: guid,
      firstName: 'Ada',
      lastName: 'Lovelace',
      birthDate: '1980-01-02',
    }
    const patient = (id: number) =>
      Object.assign(new CdrPatient(), {
        id,
        orgId: 4,
        slug: `p-${id}`,
        noahPatientGuid: null,
        givenName: 'Ada',
        familyName: 'Lovelace',
        dateOfBirth: '1980-01-02',
        deactivatedAt: null,
      })
    const queries: string[] = []
    const saves: unknown[] = []
    const manager = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql)
        if (sql.includes('INSERT INTO cdr_source_capture')) return { affectedRows: 1, insertId: 9 }
        return []
      }),
      getRepository: () => ({
        create: (row: unknown) => row,
        save: async (row: unknown) => {
          saves.push(row)
          return row
        },
      }),
    }
    const dataSource = {
      query: async () => [],
      transaction: async (fn: (m: typeof manager) => Promise<unknown>) => fn(manager),
    }
    const harvest = new NoahEsHarvestService({
      dataSource: dataSource as unknown as DataSource,
      connections: {} as never,
      api: {} as never,
    })
    const one = await harvest.persistPatient({
      org: { id: 4, slug: 'practice' } as Org,
      run: { id: 'run-1' } as CdrIngestionRun,
      resolver: new NoahKbExportPatientResolver([patient(1)]),
      noahEs: 5,
      chart,
      counts: emptyNoahEsHarvestCounts(),
      patients: new Map(),
    })
    expect(one).toMatchObject({ kind: 'actions', match: 'name' })
    expect(queries.some((sql) => sql.includes('noah_patient_guid = ?'))).toBe(true)
    expect(saves).toEqual([])

    queries.length = 0
    const two = await harvest.persistPatient({
      org: { id: 4, slug: 'practice' } as Org,
      run: { id: 'run-1' } as CdrIngestionRun,
      resolver: new NoahKbExportPatientResolver([patient(1), patient(2)]),
      noahEs: 5,
      chart,
      counts: emptyNoahEsHarvestCounts(),
      patients: new Map(),
    })
    expect(two).toEqual({ kind: 'ambiguous' })
    expect(saves).toEqual([])
    expect(queries.some((sql) => sql.includes('noah_patient_guid'))).toBe(false)
  })

  it('counts and logs a chart-size rejection only after the capture commits', async () => {
    const guid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    const marker = 'CHART_MARKER_DO_NOT_LOG'
    const chart = {
      patientId: guid,
      firstName: 'Ada',
      lastName: 'Lovelace',
      birthDate: '1980-01-02',
      note: `${marker}${'n'.repeat(NOAH_ES_CAPTURE_STRING_CAP_BYTES)}`,
    }
    const patient = Object.assign(new CdrPatient(), {
      id: 1,
      orgId: 4,
      slug: 'p-1',
      noahPatientGuid: null,
      givenName: 'Ada',
      familyName: 'Lovelace',
      dateOfBirth: '1980-01-02',
      deactivatedAt: null,
    })
    const counts = emptyNoahEsHarvestCounts()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const dataSource = {
      query: async () => [],
      transaction: async (fn: (manager: unknown) => Promise<unknown>) => {
        const manager = {
          query: async (sql: string) => {
            if (sql.includes('INSERT INTO cdr_source_capture')) {
              return { affectedRows: 1, insertId: 9 }
            }
            return []
          },
          getRepository: () => ({
            create: (row: unknown) => row,
            save: async (row: unknown) => row,
            findOne: async () => ({ id: '9', slug: 'chartslug0123456789ab' }),
          }),
        }
        return fn(manager)
      },
    }
    const harvest = new NoahEsHarvestService({
      dataSource: dataSource as unknown as DataSource,
      connections: {} as never,
      api: {} as never,
    })
    try {
      const outcome = await harvest.persistPatient({
        org: { id: 4, slug: 'practice' } as Org,
        run: { id: 'run-1' } as CdrIngestionRun,
        resolver: new NoahKbExportPatientResolver([patient]),
        noahEs: 5,
        chart,
        counts,
        patients: new Map(),
      })
      expect(outcome).toMatchObject({ kind: 'actions' })
      expect(counts.parseRejected.over_capture_string_cap).toBe(1)
      const logged = JSON.stringify(spy.mock.calls)
      expect(logged).toContain('[noah-es] parse_rejected')
      expect(logged).toContain('chartslug0123456789ab')
      expect(logged).toContain('over_capture_string_cap')
      expect(logged).not.toContain(marker)

      const rolled = emptyNoahEsHarvestCounts()
      const failing = new NoahEsHarvestService({
        dataSource: {
          query: async () => [],
          transaction: async () => {
            throw new Error('db down')
          },
        } as unknown as DataSource,
        connections: {} as never,
        api: {} as never,
      })
      spy.mockClear()
      const failed = await failing.persistPatient({
        org: { id: 4, slug: 'practice' } as Org,
        run: { id: 'run-1' } as CdrIngestionRun,
        resolver: new NoahKbExportPatientResolver([patient]),
        noahEs: 5,
        chart,
        counts: rolled,
        patients: new Map(),
      })
      expect(failed).toEqual({ kind: 'failed' })
      expect(rolled.parseRejected.over_capture_string_cap).toBe(0)
      expect(JSON.stringify(spy.mock.calls)).not.toContain('[noah-es] parse_rejected')
    } finally {
      spy.mockRestore()
    }
  })
})

describe('shutdown and subscription liveness', () => {
  it('returns running rows to pending with attempt + 1, including a stale heartbeat', async () => {
    const sql: string[] = []
    const dataSource = {
      query: vi.fn(async (text: string) => {
        sql.push(text)
      }),
    }
    await reclaimRunningNoahEsEvents(dataSource as unknown as DataSource, 'holder-a')
    await reclaimStaleNoahEsEvents(dataSource as unknown as DataSource, new Date())
    await deleteExpiredNoahEsEchoes(dataSource as unknown as DataSource, new Date())
    expect(sql[0]).toContain("status = 'pending'")
    expect(sql[0]).toContain('attempt = attempt + 1')
    expect(sql[0]).toContain('claimed_by = ?')
    expect(sql[1]).toContain('heartbeat_at')
    expect(sql[1]).toContain('attempt = attempt + 1')
    expect(sql[2]).toContain('DELETE FROM noah_es_write_echo')
  })

  it('alarms a missing subscription with nothing waiting, and stays quiet when registered', async () => {
    const previous = process.env.HIMSA_NOAH_ES_TARGET
    process.env.HIMSA_NOAH_ES_TARGET = 'qa'
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const missing = connection({ eventSubscriptionState: 'missing' })
    const quiet = connection({ id: 8, eventSubscriptionState: 'active' })
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('MIN(created_at)')) return [{ oldest: null }]
        return []
      }),
      getRepository: () => ({
        find: async () => [missing],
        findOne: async () => null,
        save: async () => undefined,
      }),
    }
    const settings = {
      getNoahEsEventBacklogAlarmSeconds: async () => 3600,
      getNoahEsSubscriptionCheckIntervalMinutes: async () => 360,
    }
    const catchUp = {
      dataSource: dataSource as unknown as DataSource,
      platformSettings: settings as never,
      secrets: {} as never,
      encryptedFields: {} as never,
      now: new Date(),
    }
    await prepareNoahEsEventCatchUp(catchUp)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('subscription=missing'))
    expect(error).toHaveBeenCalledWith(expect.stringContaining('backlogAgeSeconds=0'))

    error.mockClear()
    dataSource.getRepository = () =>
      ({
        find: async () => [quiet],
        findOne: async () => null,
        save: async () => undefined,
      }) as never
    await prepareNoahEsEventCatchUp({ ...catchUp, now: new Date() })
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
    if (previous == null) delete process.env.HIMSA_NOAH_ES_TARGET
    else process.env.HIMSA_NOAH_ES_TARGET = previous
  })

  it('does not alarm an unregistered practice when the target does not register webhooks', async () => {
    const previous = process.env.HIMSA_NOAH_ES_TARGET
    process.env.HIMSA_NOAH_ES_TARGET = 'us'
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const row = connection({ eventSubscriptionState: 'not_registered', eventSubscriptionId: null })
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('MIN(created_at)')) return [{ oldest: null }]
        return []
      }),
      getRepository: () => ({
        find: async () => [row],
        findOne: async () => null,
        save: async () => undefined,
        create: (item: object) => item,
      }),
    }
    try {
      await prepareNoahEsEventCatchUp({
        dataSource: dataSource as unknown as DataSource,
        platformSettings: {
          getNoahEsEventBacklogAlarmSeconds: async () => 3600,
          getNoahEsSubscriptionCheckIntervalMinutes: async () => 360,
        } as never,
        secrets: {} as never,
        encryptedFields: {} as never,
        now: new Date(),
      })
      expect(error).not.toHaveBeenCalled()
    } finally {
      error.mockRestore()
      if (previous == null) delete process.env.HIMSA_NOAH_ES_TARGET
      else process.env.HIMSA_NOAH_ES_TARGET = previous
    }
  })

  it('marks the practice missing when HIMSA no longer has the subscription', async () => {
    const previous = process.env.HIMSA_NOAH_ES_TARGET
    process.env.HIMSA_NOAH_ES_TARGET = 'qa'
    const read = vi
      .spyOn(NoahEsApiClient.prototype, 'readEventSubscription')
      .mockResolvedValue({ found: false, endpointUrl: null })
    const row = connection({
      eventSubscriptionId: 'sub-1',
      eventSubscriptionState: 'active',
      subscriptionCheckedAt: new Date(0),
    })
    const dataSource = {
      query: vi.fn(async () => []),
      getRepository: () => ({
        find: async () => [row],
        findOne: async () => null,
        save: async (saved: NoahEsConnection) => saved,
        create: (item: object) => item,
      }),
    }
    try {
      await prepareNoahEsEventCatchUp({
        dataSource: dataSource as unknown as DataSource,
        platformSettings: {
          getNoahEsEventBacklogAlarmSeconds: async () => 3600,
          getNoahEsSubscriptionCheckIntervalMinutes: async () => 360,
        } as never,
        secrets: {} as never,
        encryptedFields: {} as never,
        now: new Date(),
      })
      expect(read).toHaveBeenCalled()
      expect(row.eventSubscriptionState).toBe('missing')
    } finally {
      read.mockRestore()
      if (previous == null) delete process.env.HIMSA_NOAH_ES_TARGET
      else process.env.HIMSA_NOAH_ES_TARGET = previous
    }
  })

  it('does not send the bearer token to a stored API address off the target allowlist', async () => {
    const previous = process.env.HIMSA_NOAH_ES_TARGET
    process.env.HIMSA_NOAH_ES_TARGET = 'qa'
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const read = vi
      .spyOn(NoahEsApiClient.prototype, 'readEventSubscription')
      .mockResolvedValue({ found: true, endpointUrl: null })
    const row = connection({
      apiBaseUrl: 'https://evil.example',
      eventSubscriptionId: 'sub-1',
      eventSubscriptionState: 'active',
      subscriptionCheckedAt: new Date(0),
    })
    const dataSource = {
      query: vi.fn(async () => []),
      getRepository: () => ({
        find: async () => [row],
        findOne: async () => null,
        save: async (saved: NoahEsConnection) => saved,
        create: (item: object) => item,
      }),
    }
    try {
      await prepareNoahEsEventCatchUp({
        dataSource: dataSource as unknown as DataSource,
        platformSettings: {
          getNoahEsEventBacklogAlarmSeconds: async () => 3600,
          getNoahEsSubscriptionCheckIntervalMinutes: async () => 360,
        } as never,
        secrets: {} as never,
        encryptedFields: {} as never,
        now: new Date(),
      })
      expect(read).not.toHaveBeenCalled()
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining('stored API address is not on the target allowlist'),
      )
      expect(error.mock.calls.some((call) => String(call[0]).includes('evil.example'))).toBe(false)
    } finally {
      read.mockRestore()
      error.mockRestore()
      if (previous == null) delete process.env.HIMSA_NOAH_ES_TARGET
      else process.env.HIMSA_NOAH_ES_TARGET = previous
    }
  })
})
