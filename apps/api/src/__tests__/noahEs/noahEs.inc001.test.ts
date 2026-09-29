import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { NOAH_ES_SOURCES, ORG_TYPE_BY_KEY } from '@quiver/types'
import { routeSunoNoahDataType } from '../../cdr/adapters/suno/sunoNoahDataTypeMap'
import { createNoahEsOperatorController } from '../../controllers/noahEsController'
import { createNoahEsPublicRouter } from '../../routes/noahEsPublic'
import { PlaintextTooLargeError } from '../../services/crypto/EncryptedFieldService'
import {
  applyNoahEsTransition,
  createNoahEsConnectionShell,
  createNoahEsRequestShell,
} from '../../services/noahEs/applyNoahEsTransition'
import { allowlistedHttpsUrl, allowlistedPortalUrl } from '../../services/noahEs/allowlist'
import {
  buildNoahEsAppConnectionRequestBody,
  noahEsRequestedGrantNames,
} from '../../services/noahEs/buildNoahEsAppConnectionRequestBody'
import { collectGrantItems } from '../../services/noahEs/grantSnapshot'
import {
  NoahEsApiClient,
  NoahEsClientCredentialsRejected,
  NoahEsUpstreamError,
  noahEsAppConnectionUrl,
  readNoahEsAppConnectionResponse,
  type NoahEsApiClientPort,
} from '../../services/noahEs/NoahEsApiClient'
import {
  NoahEsConnectionService,
  NoahEsHimsaRejectedError,
  NoahEsInvalidTenantError,
  NoahEsSubmitIncompleteError,
  NoahEsSubmitRateLimitedError,
  NoahEsSystemTokenRejectedError,
  NoahEsTenantConflictError,
  noahEsIdempotencyKey,
  type NoahEsAuditEvent,
  type NoahEsFieldCipher,
} from '../../services/noahEs/noahEsConnectionService'
import {
  NOAH_ES_APP_CONNECTION_MAX,
  NOAH_ES_APP_CONNECTION_WINDOW_MS,
  NOAH_ES_SUBMIT_MAX,
  NOAH_ES_SUBMIT_WINDOW_MS,
} from '../../services/noahEs/noahEsStore'
import { resolveNoahEsTarget } from '../../services/noahEs/noahEsTargets'
import { NOAH_ES_TOKEN_DUMMY, tokenMaterial } from '../../services/noahEs/tokenCrypto'
import { MemoryNoahEsStore } from './memoryNoahEsStore'

const AUD = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const GUID_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const GUID_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const PORTAL = 'https://portal.example.test/ManageAppConnections/Approve?id=1'

function cipher(): NoahEsFieldCipher & { values: Map<string, string> } {
  const values = new Map<string, string>()
  let n = 0
  return {
    values,
    async encrypt(plaintext, purpose, subject) {
      if (Buffer.byteLength(plaintext) > 3072) {
        throw new PlaintextTooLargeError(Buffer.byteLength(plaintext), 3072)
      }
      const id = `${purpose}:${subject}:${n++}`
      values.set(id, plaintext)
      return `v1fake:${id}`
    },
    async decrypt(ciphertext) {
      const value = values.get(ciphertext.slice('v1fake:'.length))
      if (value == null) {
        throw new Error('decrypt failed')
      }
      return value
    },
  }
}

function harness(opts?: {
  failClientCredentials?: boolean
  upstreamStatus?: number | null
  portalUrl?: string
  failOnce?: boolean
}) {
  const store = new MemoryNoahEsStore()
  store.orgs.push({ id: 2, slug: 'acme', name: 'Acme Hearing', type: AUD })
  const posts: Array<{
    apiBaseUrl: string
    tenantId: string
    body: unknown
    idempotencyKey: string
  }> = []
  let failedOnce = false
  const audits: NoahEsAuditEvent[] = []
  const api: NoahEsApiClientPort = {
    async appConnectionRequest(input) {
      posts.push({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: input.tenantId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      if (opts?.failOnce && !failedOnce) {
        failedOnce = true
        throw new NoahEsUpstreamError(null)
      }
      if (opts?.failClientCredentials) {
        throw new NoahEsClientCredentialsRejected()
      }
      if (opts?.upstreamStatus != null) {
        throw new NoahEsUpstreamError(opts.upstreamStatus)
      }
      const parsed = readNoahEsAppConnectionResponse({
        appConnectionId: 'app-1',
        appPortalUrl: opts?.portalUrl ?? PORTAL,
        currentUserCanApproveRequests: false,
      })
      if (parsed == null) {
        throw new Error('portal')
      }
      return parsed
    },
    async getCurrentDataAccess() {
      return { status: 200, body: { items: [] } }
    },
  }
  const service = new NoahEsConnectionService({
    store,
    cipher: cipher(),
    api,
    config: {
      apiBaseUrl: 'https://api.example.test',
      apiHosts: ['api.example.test'],
      portalHosts: ['portal.example.test'],
    },
  })
  const audit = async (event: NoahEsAuditEvent) => {
    audits.push(event)
  }
  return { store, service, posts, audits, audit, api }
}

/** Real HIMSA client. Fetch is stubbed by the caller. */
function realClientService() {
  const store = new MemoryNoahEsStore()
  store.orgs.push({ id: 2, slug: 'acme', name: 'Acme Hearing', type: AUD })
  const audits: NoahEsAuditEvent[] = []
  const client = new NoahEsApiClient({
    secrets: {
      getJson: async () => ({ clientId: 'cid', clientSecret: 'sec' }),
    } as never,
    envName: 'test',
    tokenUrl: 'https://idp.example.test/connect/token',
    tokenHosts: ['idp.example.test'],
  })
  const service = new NoahEsConnectionService({
    store,
    cipher: cipher(),
    api: client,
    config: {
      apiBaseUrl: 'https://api.example.test',
      apiHosts: ['api.example.test'],
      portalHosts: ['portal.example.test'],
    },
  })
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = { homeUserId: 7 } as never
    req.audit = {
      log: async (event: { details?: { outcome?: string; tenantId?: string } }) => {
        audits.push({
          action: 'noah_es.connection.submit',
          resourceType: 'noah_es_connection',
          resourceId: 1,
          actorUserId: 7,
          actorOrgId: 2,
          requestSlug: 'acme',
          outcome: event.details?.outcome ?? '',
          tenantId: event.details?.tenantId,
        })
      },
    } as never
    next()
  })
  app.post(
    '/api/orgs/:slug/noah-es-connection/app-connection',
    createNoahEsOperatorController(service).start,
  )
  return { app, store, audits }
}

describe('NOAH ES Increment-001', () => {
  it('builds DoNotRequest with the locked field list and ingested data types', () => {
    const body = buildNoahEsAppConnectionRequestBody()
    expect(body.controlPatientManagement).toBe('DoNotRequest')
    expect(body.userAccountAccessLevel).toBe('Basic')
    expect(body.patientFields).toEqual(['FirstName', 'LastName', 'BirthDate'])
    for (const code of body.dataTypes) {
      expect(['measure', 'device']).toContain(routeSunoNoahDataType(code).target)
    }
    expect(body.dataTypes).not.toEqual(expect.arrayContaining([256, 257, 259]))
    expect(noahEsRequestedGrantNames().has('FirstName')).toBe(true)
  })

  it('fails closed on an empty allowlist and rejects http, userinfo, and unexpected ports', () => {
    expect(allowlistedHttpsUrl('https://portal.example.test/a', [])).toBeNull()
    expect(allowlistedHttpsUrl('http://portal.example.test/a', ['portal.example.test'])).toBeNull()
    expect(
      allowlistedHttpsUrl('https://user:pass@portal.example.test/a', ['portal.example.test']),
    ).toBeNull()
    expect(
      allowlistedHttpsUrl('https://portal.example.test:8443/a', ['portal.example.test']),
    ).toBeNull()
    expect(
      allowlistedHttpsUrl('https://portal.example.test/a', ['portal.example.test']),
    ).not.toBeNull()
  })

  it('rejects a second connection for the same practice and does not write care_signup', async () => {
    expect(NOAH_ES_SOURCES).toContain('care_signup')
    const store = new MemoryNoahEsStore()
    const first = createNoahEsConnectionShell(2)
    await store.saveConnection(first)
    const second = createNoahEsConnectionShell(2)
    await expect(store.saveConnection(second)).rejects.toThrow(/duplicate/)
    const dir = path.resolve(__dirname, '../../services/noahEs')
    const combined = readdirSync(dir)
      .filter((name) => name.endsWith('.ts'))
      .map((name) => readFileSync(path.join(dir, name), 'utf8'))
      .join('\n')
    expect(combined).not.toContain('care_signup')
    const migration = readFileSync(
      path.resolve(__dirname, '../../migrations/1745645100106-NoahEsConnection.ts'),
      'utf8',
    )
    expect(migration).toContain('UQ_noah_es_connection_org')
  })

  it('posts one AppConnection for a valid GUID and returns only the stored portal URL', async () => {
    const h = harness()
    const dto = await h.service.start('acme', 7, `  ${GUID_A.toUpperCase()}  `, h.audit)
    expect(h.posts).toHaveLength(1)
    expect(h.posts[0]?.body).toMatchObject({ controlPatientManagement: 'DoNotRequest' })
    expect(h.posts[0]?.apiBaseUrl).toBe('https://api.example.test')
    expect(h.posts[0]?.tenantId).toBe(GUID_A)
    expect(noahEsAppConnectionUrl(h.posts[0]!.apiBaseUrl, h.posts[0]!.tenantId)).toBe(
      `https://api.example.test/${GUID_A}/api/AppConnection`,
    )
    expect(h.posts[0]?.idempotencyKey).toBe(
      noahEsIdempotencyKey(h.store.connections[0]!.slug, GUID_A),
    )
    expect(h.posts[0]?.idempotencyKey.length).toBeGreaterThanOrEqual(30)
    expect(dto.operatorStatus).toBe('pending_approval')
    expect(dto.tenantId).toBe(GUID_A)
    expect(dto.portalUrl).toBe(PORTAL)
    expect(h.store.connections[0]?.tenantId).toBe(GUID_A)
    expect(h.store.requests[0]?.appPortalUrl).toBe(PORTAL)
    expect(h.audits.at(-1)?.outcome).toBe('posted')
    expect(h.audits.at(-1)?.tenantId).toBe(GUID_A)
  })

  it('rejects non-canonical tenant IDs without calling HIMSA and omits the raw value', async () => {
    const h = harness()
    const raw = [
      `{${GUID_A}}`,
      `%7B${GUID_A}%7D`,
      GUID_A.replace(/-/g, ''),
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa',
      'not-a-guid',
    ]
    for (const value of raw) {
      await expect(h.service.start('acme', 7, value, h.audit)).rejects.toBeInstanceOf(
        NoahEsInvalidTenantError,
      )
    }
    expect(h.posts).toHaveLength(0)
    expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
    const invalid = h.audits.filter((event) => event.outcome === 'invalid_format')
    expect(invalid).toHaveLength(raw.length)
    const blob = JSON.stringify(invalid)
    for (const value of raw) {
      expect(blob).not.toContain(value)
    }
    expect(invalid.every((event) => event.tenantId == null)).toBe(true)
  })

  it('leaves the practice unconnected on HIMSA 404 and accepts a corrected GUID', async () => {
    const h = harness({ upstreamStatus: 404 })
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsHimsaRejectedError,
    )
    expect(h.store.connections[0]?.operatorStatus).toBe('not_started')
    expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
    expect(h.store.connections[0]?.claimedTenantId ?? null).toBeNull()
    expect(h.audits.at(-1)?.outcome).toBe('himsa_rejected')
    h.api.appConnectionRequest = async (input) => {
      h.posts.push({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: input.tenantId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      return { appConnectionId: 'app-2', appPortalUrl: PORTAL }
    }
    const dto = await h.service.start('acme', 7, GUID_B, h.audit)
    expect(dto.tenantId).toBe(GUID_B)
    expect(dto.operatorStatus).toBe('pending_approval')
  })

  it('does not post again for the same tenant and refuses a different one', async () => {
    const h = harness()
    const first = await h.service.start('acme', 7, GUID_A, h.audit)
    const again = await h.service.start('acme', 7, GUID_A, h.audit)
    expect(h.posts).toHaveLength(1)
    expect(again.portalUrl).toBe(first.portalUrl)
    expect(h.audits.at(-1)?.outcome).toBe('reused')
    await expect(h.service.start('acme', 7, GUID_B, h.audit)).rejects.toBeInstanceOf(
      NoahEsTenantConflictError,
    )
    expect(h.posts).toHaveLength(1)
    expect(h.audits.at(-1)?.outcome).toBe('refused_other_tenant')
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = { homeUserId: 7 } as never
      req.audit = {
        log: async (event: { details?: { tenantId?: string } }) => {
          h.audits.push({
            action: 'http',
            resourceType: 'noah_es_connection',
            resourceId: 1,
            actorUserId: 7,
            actorOrgId: 2,
            requestSlug: 'http',
            outcome: 'http',
            tenantId: event.details?.tenantId,
          })
        },
      } as never
      next()
    })
    const controller = createNoahEsOperatorController(h.service)
    app.post('/api/orgs/:slug/noah-es-connection/app-connection', controller.start)
    const denied = await request(app)
      .post('/api/orgs/acme/noah-es-connection/app-connection')
      .send({ tenantId: GUID_B, portalUrl: 'https://evil.example/phish' })
    expect(denied.status).toBe(409)
    expect(denied.body.tenantId).toBe(GUID_A)
    expect(JSON.stringify(denied.body)).not.toContain('evil.example')
  })

  it('lets two concurrent different tenants produce one AppConnection post', async () => {
    const h = harness()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    h.api.appConnectionRequest = async (input) => {
      h.posts.push({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: input.tenantId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      await gate
      return { appConnectionId: 'app-1', appPortalUrl: PORTAL }
    }
    const pending = Promise.allSettled([
      h.service.start('acme', 7, GUID_A, h.audit),
      h.service.start('acme', 7, GUID_B, h.audit),
    ])
    for (let i = 0; i < 20 && h.posts.length < 1; i += 1) {
      await new Promise((resolve) => setImmediate(resolve))
    }
    expect(h.posts).toHaveLength(1)
    release()
    const settled = await pending
    const fulfilled = settled.filter((item) => item.status === 'fulfilled')
    const rejected = settled.filter((item) => item.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(h.posts).toHaveLength(1)
  })

  it('reuses the same X-Idempotent-ID after a timeout', async () => {
    const h = harness({ failOnce: true })
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsSubmitIncompleteError,
    )
    expect(h.store.connections[0]?.claimedTenantId).toBe(GUID_A)
    expect(h.audits.at(-1)?.outcome).toBe('upstream_failed')
    expect(h.audits.at(-1)?.tenantId).toBe(GUID_A)
    const pending = await h.service.getOperatorStatus('acme', h.audit)
    expect(pending.tenantId).toBeNull()
    expect(pending.claimedTenantId).toBe(GUID_A)
    await expect(h.service.start('acme', 7, GUID_B, h.audit)).rejects.toMatchObject({
      connection: { claimedTenantId: GUID_A, tenantId: null },
    })
    const dto = await h.service.start('acme', 7, GUID_A, h.audit)
    expect(h.posts).toHaveLength(2)
    expect(h.posts[0]?.idempotencyKey).toBe(h.posts[1]?.idempotencyKey)
    expect(h.posts[0]?.idempotencyKey.length).toBeGreaterThanOrEqual(30)
    expect(dto.portalUrl).toBe(PORTAL)
    expect(h.store.requests[0]?.idempotencyKey).toBe(h.posts[0]?.idempotencyKey)
  })

  it('does not store or return a portal URL that fails the allowlist', async () => {
    const h = harness({ portalUrl: 'https://evil.example/phish' })
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsHimsaRejectedError,
    )
    expect(h.store.requests[0]?.appPortalUrl ?? null).toBeNull()
    expect(h.store.connections[0]?.appConnectionId ?? null).toBeNull()
    expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
    expect(h.store.connections[0]?.claimedTenantId ?? null).toBeNull()
    expect(h.store.connections[0]?.operatorStatus).toBe('not_started')
    h.api.appConnectionRequest = async (input) => {
      h.posts.push({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: input.tenantId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      return { appConnectionId: 'app-2', appPortalUrl: PORTAL }
    }
    const corrected = await h.service.start('acme', 7, GUID_B, h.audit)
    expect(corrected.tenantId).toBe(GUID_B)
    expect(h.posts).toHaveLength(2)
    const qa = resolveNoahEsTarget('qa').portalHosts
    expect(
      allowlistedPortalUrl('https://portal.eu.noah-es.com/ManageAppConnections/Approve?id=1', qa),
    ).toBeNull()
    expect(
      allowlistedPortalUrl('http://portal.qa.eu.noah-es.com/ManageAppConnections/Approve', qa),
    ).toBeNull()
    expect(allowlistedPortalUrl('https://portal.qa.eu.noah-es.com/elsewhere', qa)).toBeNull()
    expect(
      allowlistedPortalUrl(
        'https://evil.portal.qa.eu.noah-es.com/ManageAppConnections/Approve',
        qa,
      ),
    ).toBeNull()
    expect(
      allowlistedPortalUrl(
        'https://portal.qa.eu.noah-es.com/ManageAppConnections/Approve?id=1',
        qa,
      ),
    ).not.toBeNull()
  })

  it('records app-credentials rejection on the operator connection and does not mark it pending', async () => {
    const h = harness({ failClientCredentials: true })
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsSystemTokenRejectedError,
    )
    expect(h.store.connections[0]?.operatorStatus).toBe('not_started')
    expect(h.store.connections[0]?.lastFailureCode).toBe('client_credentials_rejected')
    expect(h.store.connections[0]?.claimedTenantId ?? null).toBeNull()
    expect(h.audits.at(-1)?.outcome).toBe('system_token_rejected')
    const dto = await h.service.getOperatorStatus('acme', h.audit)
    expect(dto.lastFailure).toBe('client_credentials_rejected')
    expect(dto.operatorStatus).not.toBe('pending_approval')
  })

  it('trips the shared app-connection ceiling without calling HIMSA', async () => {
    const h = harness()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (let i = 0; i < NOAH_ES_APP_CONNECTION_MAX; i += 1) {
      await h.store.consumeRate(
        'noah-es-app-connection',
        NOAH_ES_APP_CONNECTION_MAX,
        NOAH_ES_APP_CONNECTION_WINDOW_MS,
      )
    }
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsSubmitRateLimitedError,
    )
    expect(h.posts).toHaveLength(0)
    expect(h.audits.at(-1)?.outcome).toBe('rate_limited')
    expect(error).toHaveBeenCalledWith('[noah-es] app-connection ceiling')
    expect(h.store.connections[0]?.claimedTenantId ?? null).toBeNull()
    error.mockRestore()
    for (let i = 0; i < NOAH_ES_SUBMIT_MAX; i += 1) {
      await h.store.consumeRate('noah-es-submit:7:2', NOAH_ES_SUBMIT_MAX, NOAH_ES_SUBMIT_WINDOW_MS)
    }
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsSubmitRateLimitedError,
    )
    expect(h.posts).toHaveLength(0)
    expect(h.audits.at(-1)?.outcome).toBe('rate_limited')
    expect(h.audits.at(-1)?.tenantId).toBe(GUID_A)
  })

  it('does not spend the submit limit on an invalid tenant ID', async () => {
    const h = harness()
    for (let i = 0; i < NOAH_ES_SUBMIT_MAX + 2; i += 1) {
      await expect(h.service.start('acme', 7, 'not-a-guid', h.audit)).rejects.toBeInstanceOf(
        NoahEsInvalidTenantError,
      )
    }
    const dto = await h.service.start('acme', 7, GUID_A, h.audit)
    expect(dto.tenantId).toBe(GUID_A)
    expect(h.posts).toHaveLength(1)
    const invalid = h.audits.filter((event) => event.outcome === 'invalid_format')
    expect(invalid.length).toBeGreaterThan(NOAH_ES_SUBMIT_MAX)
    expect(invalid.every((event) => event.tenantId == null)).toBe(true)
  })

  it('does not overwrite a committed connection when app credentials are rejected', async () => {
    const h = harness()
    h.api.appConnectionRequest = async () => {
      const row = h.store.connections[0]!
      row.tenantId = GUID_B
      row.operatorStatus = 'pending_approval'
      row.claimedTenantId = GUID_B
      row.appConnectionId = 'other'
      throw new NoahEsClientCredentialsRejected()
    }
    await expect(h.service.start('acme', 7, GUID_A, h.audit)).rejects.toBeInstanceOf(
      NoahEsSystemTokenRejectedError,
    )
    expect(h.store.connections[0]?.tenantId).toBe(GUID_B)
    expect(h.store.connections[0]?.operatorStatus).toBe('pending_approval')
    expect(h.store.connections[0]?.claimedTenantId).toBe(GUID_B)
    expect(h.store.connections[0]?.appConnectionId).toBe('other')
    expect(h.store.connections[0]?.lastFailureCode ?? null).toBeNull()
  })

  it('tells the operator to submit the same tenant again when the post does not finish', async () => {
    const h = harness({ failOnce: true })
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = { homeUserId: 7 } as never
      req.audit = {
        log: async (event: { details?: { outcome?: string; tenantId?: string } }) => {
          h.audits.push({
            action: 'noah_es.connection.submit',
            resourceType: 'noah_es_connection',
            resourceId: 1,
            actorUserId: 7,
            actorOrgId: 2,
            requestSlug: 'acme',
            outcome: event.details?.outcome ?? '',
            tenantId: event.details?.tenantId,
          })
        },
      } as never
      next()
    })
    const controller = createNoahEsOperatorController(h.service)
    app.post('/api/orgs/:slug/noah-es-connection/app-connection', controller.start)
    const stalled = await request(app)
      .post('/api/orgs/acme/noah-es-connection/app-connection')
      .send({ tenantId: GUID_A })
    expect(stalled.status).toBe(502)
    expect(stalled.text).not.toContain('could not be refreshed')
    expect(stalled.body.detail).toBe(`Submit ${GUID_A} again.`)
    expect(h.audits.at(-1)?.outcome).toBe('upstream_failed')
    expect(h.audits.at(-1)?.tenantId).toBe(GUID_A)
    const again = await request(app)
      .post('/api/orgs/acme/noah-es-connection/app-connection')
      .send({ tenantId: GUID_A })
    expect(again.status).toBe(200)
    expect(again.body.tenantId).toBe(GUID_A)
  })

  it.each([
    ['dropped connection', 'transport'],
    ['non-JSON body', 'body'],
  ] as const)(
    'asks for the same tenant again after a %s from the HIMSA client',
    async (_label, failure) => {
      const idempotencyKeys: string[] = []
      let appCalls = 0
      vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit): Promise<Response> => {
        const key = new Headers(init?.headers).get('x-idempotent-id')
        if (String(url).endsWith('/connect/token')) {
          return Response.json({ access_token: 'tok', expires_in: 3600 })
        }
        if (key != null) {
          idempotencyKeys.push(key)
        }
        appCalls += 1
        if (appCalls === 1 && failure === 'transport') {
          throw new TypeError('fetch failed')
        }
        if (appCalls === 1 && failure === 'body') {
          return new Response('not-json', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        return Response.json({ appConnectionId: 'app-1', appPortalUrl: PORTAL })
      })
      try {
        const h = realClientService()
        const stalled = await request(h.app)
          .post('/api/orgs/acme/noah-es-connection/app-connection')
          .send({ tenantId: GUID_A })
        expect(stalled.status).toBe(502)
        expect(stalled.text).not.toContain('Request failed')
        expect(stalled.body.detail).toBe(`Submit ${GUID_A} again.`)
        expect(h.audits.at(-1)?.outcome).toBe('upstream_failed')
        expect(h.audits.at(-1)?.tenantId).toBe(GUID_A)
        expect(h.store.connections[0]?.claimedTenantId).toBe(GUID_A)
        expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
        const again = await request(h.app)
          .post('/api/orgs/acme/noah-es-connection/app-connection')
          .send({ tenantId: GUID_A })
        expect(again.status).toBe(200)
        expect(again.body.portalUrl).toBe(PORTAL)
        expect(idempotencyKeys).toHaveLength(2)
        expect(idempotencyKeys[0]).toBe(idempotencyKeys[1])
        expect(idempotencyKeys[0]!.length).toBeGreaterThanOrEqual(30)
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it('returns 404 for the old callback and does not call HIMSA from the public router', async () => {
    const h = harness()
    const app = express()
    app.use('/noah-es', createNoahEsPublicRouter())
    const callback = await request(app)
      .get('/noah-es/oidc/callback')
      .query({ code: 'c', state: 's' })
    const approve = await request(app)
      .post('/noah-es/approve/token/continue')
      .send({ tenantId: GUID_A })
    expect(callback.status).toBe(404)
    expect(approve.status).toBe(404)
    expect(h.posts).toHaveLength(0)
    const source = readFileSync(path.resolve(__dirname, '../../routes/noahEsPublic.ts'), 'utf8')
    expect(source).not.toContain('appConnection')
    expect(source).not.toContain('NoahEsApiClient')
  })

  it('leaves a pending connection pending on 404 and revokes after a granted snapshot', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({ status: 404, body: null })
    const still = await h.service.refresh('acme', h.audit)
    expect(still.operatorStatus).toBe('pending_approval')
    const connection = h.store.connections[0]!
    const requestRow = h.store.requests.find((row) => row.tokenState === 'pending_himsa')!
    applyNoahEsTransition(connection, requestRow, {
      kind: 'grant',
      items: [{ name: 'FirstName', status: 'Granted' }],
      priorHadGranted: false,
      now: new Date(),
    })
    const box = cipher()
    connection.grantSnapshotCiphertext = await box.encrypt(
      JSON.stringify({
        PatientFields: [{ Field: 'FirstName', Access: 'Granted' }],
      }),
      'noah_es_connection.grant_snapshot',
      connection.slug,
    )
    const revokeService = new NoahEsConnectionService({
      store: h.store,
      cipher: box,
      api: h.api,
      config: {
        apiBaseUrl: 'https://api.example.test',
        apiHosts: ['api.example.test'],
        portalHosts: ['portal.example.test'],
      },
    })
    const revoked = await revokeService.refresh('acme', h.audit)
    expect(revoked.operatorStatus).toBe('revoked')
  })

  it('assigns operator status only inside applyNoahEsTransition and keeps fetch out of the state machine', () => {
    const root = path.resolve(__dirname, '../..')
    const hits: string[] = []
    function walk(dir: string): void {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) {
          if (name === '__tests__' || name === 'node_modules') continue
          walk(full)
          continue
        }
        if (!name.endsWith('.ts')) continue
        if (full.endsWith(`${path.sep}applyNoahEsTransition.ts`)) continue
        const text = readFileSync(full, 'utf8')
        if (/\.operatorStatus\s*=(?!=)/.test(text) || /\.tokenState\s*=(?!=)/.test(text)) {
          hits.push(full)
        }
        if (/operatorStatus:\s*'/.test(text) || /tokenState:\s*'/.test(text)) {
          hits.push(full)
        }
      }
    }
    walk(root)
    expect(hits).toEqual([])
    const stateMachine = ['noahEsConnectionService.ts', 'applyNoahEsTransition.ts']
    for (const name of stateMachine) {
      const text = readFileSync(path.join(root, 'services/noahEs', name), 'utf8')
      expect(text).not.toMatch(/\bfetch\s*\(/)
    }
    for (const name of ['NoahEsApiClient.ts', 'NoahEsPlatformSecret.ts']) {
      const text = readFileSync(path.join(root, 'services/noahEs', name), 'utf8')
      expect(text).not.toContain('process.env')
    }
  })

  it('refuses a non-allowlisted token URL', async () => {
    const client = new NoahEsApiClient({
      secrets: {} as never,
      envName: 'test',
      tokenUrl: 'https://evil.example/connect/token',
      tokenHosts: ['idp.example.test'],
    })
    await expect(
      client.getCurrentDataAccess({ apiBaseUrl: 'https://api.example.test', tenantId: GUID_A }),
    ).rejects.toBeInstanceOf(NoahEsUpstreamError)
  })

  it('scores only requested HIMSA grant rows', () => {
    const full = collectGrantItems({
      PatientFields: [
        { Field: 'FirstName', Access: 'Granted' },
        { Field: 'LastName', Access: 'Granted' },
        { Field: 'BirthDate', Access: 'Granted' },
      ],
      DataTypes: buildNoahEsAppConnectionRequestBody().dataTypes.map((code) => ({
        Field: code,
        Access: 'Granted',
      })),
      UserAccountAccessLevels: [
        { Field: 'Basic', Access: 'Granted' },
        { Field: 'Advanced', Access: 'Denied' },
        { Field: 'Limited', Access: 'PendingApproval' },
      ],
      ControlPatientManagement: 'NotRequested',
    })
    const connection = createNoahEsConnectionShell(2)
    const requestRow = createNoahEsRequestShell({
      connectionId: 1,
      orgId: 2,
      tokenHash: Buffer.alloc(32, 1),
      tokenExpiresAt: new Date(Date.now() + 1000),
    })
    applyNoahEsTransition(connection, requestRow, {
      kind: 'grant',
      items: full,
      priorHadGranted: false,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('connected_full')
    const onlyFirst = collectGrantItems({
      PatientFields: [{ Field: 'FirstName', Access: 'Granted' }],
      patientFields: [{ field: 'FirstName', access: 'Denied' }],
    })
    expect(onlyFirst).toEqual([{ name: 'FirstName', status: 'Granted' }])
    applyNoahEsTransition(connection, requestRow, {
      kind: 'grant',
      items: onlyFirst,
      priorHadGranted: false,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('connected_partial')
    const deniedAndMissing = collectGrantItems({
      PatientFields: [{ Field: 'FirstName', Access: 'Denied' }],
    })
    applyNoahEsTransition(connection, requestRow, {
      kind: 'grant',
      items: deniedAndMissing,
      priorHadGranted: false,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('denied')
    expect(requestRow.tokenState).toBe('denied')
    applyNoahEsTransition(connection, requestRow, {
      kind: 'grant',
      items: deniedAndMissing,
      priorHadGranted: true,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('revoked')
    expect(requestRow.tokenState).toBe('revoked')
  })
})

describe('token material', () => {
  it('uses the dummy for a value that is not 32 bytes', () => {
    expect(tokenMaterial('abc')).toBe(NOAH_ES_TOKEN_DUMMY)
  })
})
