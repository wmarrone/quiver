import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { NOAH_ES_SOURCES, ORG_TYPE_BY_KEY } from '@quiver/types'
import { createNoahEsOperatorController } from '../../controllers/noahEsController'
import {
  MAX_PLAINTEXT_BYTES,
  PlaintextTooLargeError,
} from '../../services/crypto/EncryptedFieldService'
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
import {
  collectGrantItems,
  compactGrantSnapshot,
  grantItemsFromSnapshot,
} from '../../services/noahEs/grantSnapshot'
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
  noahEsReconnectIdempotencyKey,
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
  const box = cipher()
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
    async listPatients() {
      return { kind: 'empty' as const }
    },
    async openPatient() {
      return false
    },
  }
  const service = new NoahEsConnectionService({
    store,
    cipher: box,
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
  return { store, service, posts, audits, audit, api, cipher: box }
}

/** Real HIMSA client. Fetch is stubbed by the caller. */
function realClientService(opts?: { secretTarget?: string }) {
  const store = new MemoryNoahEsStore()
  store.orgs.push({ id: 2, slug: 'acme', name: 'Acme Hearing', type: AUD })
  const audits: NoahEsAuditEvent[] = []
  const client = new NoahEsApiClient({
    secrets: {
      getJson: async () => ({
        target: opts?.secretTarget ?? 'qa',
        clientId: 'cid',
        clientSecret: 'sec-value-xyz',
      }),
    } as never,
    envName: 'test',
    target: 'qa',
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
  it('builds the full catalog with Advanced and does not request patient management', () => {
    const body = buildNoahEsAppConnectionRequestBody()
    expect(body.controlPatientManagement).toBe('DoNotRequest')
    expect(JSON.stringify(body)).not.toContain('RequestWithNonExclusivePatientManagement')
    expect(body.userAccountAccessLevel).toBe('Advanced')
    expect(body.patientFields).toHaveLength(33)
    expect(body.patientFields).not.toContain('Unknown')
    expect(body.patientFields).toContain('Ssnumber')
    expect(body.dataTypes).toHaveLength(59)
    expect(body.dataTypes).not.toContain(127)
    expect(body.dataTypes).not.toContain(128)
    expect(body.dataTypes).toEqual(expect.arrayContaining([1, 256, 257, 259, 303]))
    expect(noahEsRequestedGrantNames().size).toBe(33 + 59 + 1)
    expect(noahEsRequestedGrantNames().has('controlPatientManagement')).toBe(false)
    const pending = [...noahEsRequestedGrantNames()].map((name) => ({
      name,
      status: 'PendingApproval' as const,
    }))
    expect(Buffer.byteLength(compactGrantSnapshot(pending))).toBeLessThanOrEqual(
      MAX_PLAINTEXT_BYTES,
    )
    const same = noahEsIdempotencyKey('acme', GUID_A, body)
    const other = noahEsIdempotencyKey('acme', GUID_A, { ...body, patientFields: ['FirstName'] })
    expect(same.length).toBeGreaterThanOrEqual(30)
    expect(same).not.toBe(other)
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
    expect(h.posts[0]?.body).toMatchObject({
      controlPatientManagement: 'DoNotRequest',
      userAccountAccessLevel: 'Advanced',
    })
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
    expect(h.store.requests[0]?.tokenState ?? null).toBeNull()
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

  it('refuses a client secret for another target without calling HIMSA and frees the tenant', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string | URL): Promise<Response> => {
      urls.push(String(url))
      return Response.json({ access_token: 'tok', expires_in: 3600 })
    })
    try {
      const h = realClientService({ secretTarget: 'us' })
      const res = await request(h.app)
        .post('/api/orgs/acme/noah-es-connection/app-connection')
        .send({ tenantId: GUID_A })
      expect(res.status).toBe(500)
      expect(res.body.title).toBe('NOAH ES app credentials are not set up')
      expect(res.body.detail).toMatch(/different target/)
      expect(res.text).not.toContain('sec-value-xyz')
      expect(res.text).not.toContain('HIMSA rejected')
      expect(urls).toEqual([])
      expect(h.audits.at(-1)?.outcome).toBe('client_secret_invalid')
      expect(h.store.connections[0]?.claimedTenantId ?? null).toBeNull()
      expect(h.store.connections[0]?.lastFailureCode ?? null).toBeNull()
      expect(h.store.connections[0]?.operatorStatus).toBe('not_started')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('lists a missing requested name as not returned and does not call it denied', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: { PatientFields: [{ Field: 'FirstName', Access: 'Granted' }] },
    })
    const dto = await h.service.refresh('acme', h.audit)
    expect(dto.operatorStatus).toBe('connected_partial')
    expect(dto.grantSummary.granted).toEqual(['FirstName'])
    expect(dto.grantSummary.denied).toEqual([])
    expect(dto.grantSummary.pending).toEqual([])
    expect(dto.grantSummary.missing).toContain('BirthDate')
    expect(dto.grantSummary.missing).toContain('1')
    expect(dto.readProbe).toMatchObject({ list: 'empty', detail: 'skipped' })
  })

  it('opens the first patient and keeps that id out of the response and the audit', async () => {
    const patientId = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: { PatientFields: [{ Field: 'FirstName', Access: 'Granted' }] },
    })
    const opened: string[] = []
    h.api.listPatients = async () => ({ kind: 'patient', patientId })
    h.api.openPatient = async (input) => {
      opened.push(input.patientId)
      return true
    }
    const dto = await h.service.refresh('acme', h.audit)
    expect(dto.readProbe).toMatchObject({ list: 'ok', detail: 'ok' })
    expect(opened).toEqual([patientId])
    expect(JSON.stringify(dto)).not.toContain(patientId)
    expect(JSON.stringify(h.audits)).not.toContain(patientId)
    expect(h.audits.some((event) => event.list === 'ok' && event.detail === 'ok')).toBe(true)
  })

  it('does not open a chart when the patient list is empty', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: { PatientFields: [{ Field: 'FirstName', Access: 'Granted' }] },
    })
    let opened = 0
    h.api.openPatient = async () => {
      opened += 1
      return true
    }
    const dto = await h.service.refresh('acme', h.audit)
    expect(dto.readProbe).toMatchObject({ list: 'empty', detail: 'skipped' })
    expect(opened).toBe(0)
  })

  it('fails the list when the body is not a patient page, and the detail when rows have no id', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: { PatientFields: [{ Field: 'FirstName', Access: 'Granted' }] },
    })
    let opened = 0
    h.api.openPatient = async () => {
      opened += 1
      return true
    }
    h.api.listPatients = async () => ({ kind: 'unrecognized' })
    const unrecognized = await h.service.refresh('acme', h.audit)
    expect(unrecognized.readProbe).toMatchObject({ list: 'failed', detail: 'skipped' })
    h.api.listPatients = async () => ({ kind: 'unreadable' })
    const unreadable = await h.service.refresh('acme', h.audit)
    expect(unreadable.readProbe).toMatchObject({ list: 'ok', detail: 'failed' })
    expect(opened).toBe(0)
  })

  it('records a chart that is not the listed patient as a failed detail', async () => {
    const patientId = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: { PatientFields: [{ Field: 'FirstName', Access: 'Granted' }] },
    })
    h.api.listPatients = async () => ({ kind: 'patient', patientId })
    h.api.openPatient = async () => false
    const dto = await h.service.refresh('acme', h.audit)
    expect(dto.readProbe).toMatchObject({ list: 'ok', detail: 'failed' })
    expect(JSON.stringify(dto)).not.toContain(patientId)
    expect(JSON.stringify(h.audits)).not.toContain(patientId)
  })

  it('keeps the grant when the patient list is refused', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: { PatientFields: [{ Field: 'FirstName', Access: 'Granted' }] },
    })
    h.api.listPatients = async () => ({ kind: 'failed' })
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = { homeUserId: 7 } as never
      req.audit = {
        log: async () => {},
      } as never
      next()
    })
    app.post(
      '/api/orgs/:slug/noah-es-connection/grant-refresh',
      createNoahEsOperatorController(h.service).refresh,
    )
    const res = await request(app).post('/api/orgs/acme/noah-es-connection/grant-refresh')
    expect(res.status).toBe(200)
    expect(res.body.operatorStatus).toBe('connected_partial')
    expect(res.body.readProbe.list).toBe('failed')
    expect(res.body.grantSummary.granted).toEqual(['FirstName'])
  })

  it('returns 404 for the old callback and does not mount a public NOAH ES router', async () => {
    const h = harness()
    const app = express()
    const callback = await request(app)
      .get('/noah-es/oidc/callback')
      .query({ code: 'c', state: 's' })
    expect(callback.status).toBe(404)
    expect(h.posts).toHaveLength(0)
    const source = readFileSync(path.resolve(__dirname, '../../app.ts'), 'utf8')
    expect(source).not.toContain("'/noah-es'")
    expect(source).not.toContain('createNoahEsPublicRouter')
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
    connection.readProbeJson = {
      checkedAt: '2026-09-29T00:00:00.000Z',
      list: 'ok',
      detail: 'ok',
    }
    const revoked = await revokeService.refresh('acme', h.audit)
    expect(revoked.operatorStatus).toBe('revoked')
    expect(revoked.readProbe).toBeNull()
    expect(revoked.grantSummary).toEqual({ granted: [], denied: [], pending: [], missing: [] })
    expect(connection.readProbeJson).toBeNull()
    expect(connection.grantSnapshotCiphertext).toBeNull()
    const again = await revokeService.refresh('acme', h.audit)
    expect(again.operatorStatus).toBe('revoked')
    expect(connection.grantSnapshotCiphertext).toBeNull()
    const reconnected = await revokeService.update('acme', 7, h.audit)
    expect(reconnected.operatorStatus).toBe('pending_approval')
    expect(reconnected.grantUpdatePending).toBe(false)
    expect(h.posts.at(-1)?.idempotencyKey).not.toBe(h.posts[0]?.idempotencyKey)
    expect(h.posts.at(-1)?.idempotencyKey).toMatch(/-r\d+$/)
    h.api.getCurrentDataAccess = async () => ({ status: 404, body: null })
    const waiting = await revokeService.refresh('acme', h.audit)
    expect(waiting.operatorStatus).toBe('pending_approval')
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
      target: 'qa',
      tokenUrl: 'https://evil.example/connect/token',
      tokenHosts: ['idp.example.test'],
    })
    await expect(
      client.getCurrentDataAccess({ apiBaseUrl: 'https://api.example.test', tenantId: GUID_A }),
    ).rejects.toBeInstanceOf(NoahEsUpstreamError)
  })

  it('scores HIMSA field, dataType, and accessLevel rows, and ignores NotRequested', () => {
    const catalog = buildNoahEsAppConnectionRequestBody()
    const shaped = collectGrantItems({
      patientFields: [{ field: 'FirstName', access: 'Granted' }],
      dataTypes: [{ dataType: 1, access: 'Granted' }],
      userAccountAccessLevels: [
        { accessLevel: 'Advanced', access: 'Granted' },
        { accessLevel: 'Basic', access: 'Denied' },
      ],
      controlPatientManagement: 'Granted',
    })
    expect(shaped.map((item) => item.name).sort()).toEqual(['1', 'Advanced', 'FirstName'].sort())
    expect(collectGrantItems({ controlPatientManagement: 'NotRequested' })).toEqual([])
    const full = collectGrantItems({
      patientFields: catalog.patientFields.map((field) => ({ field, access: 'Granted' })),
      dataTypes: catalog.dataTypes.map((dataType) => ({ dataType, access: 'Granted' })),
      userAccountAccessLevels: [{ accessLevel: 'Advanced', access: 'Granted' }],
      controlPatientManagement: 'Granted',
    })
    expect(full).toHaveLength(noahEsRequestedGrantNames().size)
    const roundTrip = grantItemsFromSnapshot(JSON.parse(compactGrantSnapshot(full)))
    expect(roundTrip).toHaveLength(full.length)
    const connection = createNoahEsConnectionShell(2)
    const requestRow = createNoahEsRequestShell({
      connectionId: 1,
      orgId: 2,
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

  it('re-posts a bound tenant without clearing the grant, and a 404 does not revoke', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: {
        patientFields: [{ field: 'FirstName', access: 'Granted' }],
        dataTypes: [{ dataType: 1, access: 'Granted' }],
      },
    })
    const granted = await h.service.refresh('acme', h.audit)
    expect(granted.operatorStatus).toBe('connected_partial')
    expect(granted.grantSummary.granted).toEqual(expect.arrayContaining(['FirstName', '1']))
    expect(granted.grantUpdatePending).toBe(false)
    const snapshot = h.store.connections[0]!.grantSnapshotCiphertext
    const stored = [...h.cipher.values.values()].at(-1) ?? ''
    expect(stored).toContain('"requested"')
    expect(stored).not.toContain('PatientFields')
    expect(Buffer.byteLength(stored)).toBeLessThanOrEqual(MAX_PLAINTEXT_BYTES)
    const probe = h.store.connections[0]!.readProbeJson
    h.api.appConnectionRequest = async (input) => {
      h.posts.push({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: input.tenantId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      return {
        appConnectionId: 'app-2',
        appPortalUrl: 'https://portal.example.test/ManageAppConnections/Approve?id=2',
      }
    }
    const updated = await h.service.update('acme', 7, h.audit)
    expect(h.posts).toHaveLength(2)
    expect(h.posts[1]?.body).toMatchObject({
      controlPatientManagement: 'DoNotRequest',
      userAccountAccessLevel: 'Advanced',
    })
    expect(Array.isArray((h.posts[1]?.body as { dataTypes: number[] }).dataTypes)).toBe(true)
    expect((h.posts[1]?.body as { dataTypes: number[] }).dataTypes).toHaveLength(59)
    expect(h.posts[1]?.idempotencyKey).toBe(h.posts[0]?.idempotencyKey)
    expect(h.posts[1]?.idempotencyKey).toBe(
      noahEsIdempotencyKey(h.store.connections[0]!.slug, GUID_A),
    )
    expect(updated.operatorStatus).toBe('connected_partial')
    expect(updated.grantUpdatePending).toBe(true)
    expect(updated.portalUrl).toContain('id=2')
    expect(h.store.connections[0]!.grantSnapshotCiphertext).toBe(snapshot)
    expect(h.store.connections[0]!.readProbeJson).toEqual(probe)
    expect(h.store.requests.some((row) => row.tokenState === 'superseded')).toBe(true)
    expect(h.store.requests.some((row) => row.tokenState === 'pending_himsa')).toBe(true)
    expect(h.audits.at(-1)?.outcome).toBe('posted')
    const repeated = await h.service.refresh('acme', h.audit)
    expect(repeated.operatorStatus).toBe('connected_partial')
    expect(repeated.grantUpdatePending).toBe(true)
    const held = h.store.connections[0]!.grantSnapshotCiphertext
    h.api.getCurrentDataAccess = async () => ({ status: 404, body: null })
    const still = await h.service.refresh('acme', h.audit)
    expect(still.operatorStatus).toBe('connected_partial')
    expect(still.grantUpdatePending).toBe(true)
    expect(h.store.connections[0]!.grantSnapshotCiphertext).toBe(held)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: {
        patientFields: [
          { field: 'FirstName', access: 'Granted' },
          { field: 'LastName', access: 'Granted' },
        ],
        dataTypes: [{ dataType: 1, access: 'Granted' }],
        controlPatientManagement: 'Granted',
      },
    })
    const approved = await h.service.refresh('acme', h.audit)
    expect(approved.grantUpdatePending).toBe(false)
    expect(approved.grantSummary.granted).toEqual(expect.arrayContaining(['LastName']))
    expect(approved.grantSummary.granted).not.toContain('controlPatientManagement')
  })

  it('clears a waiting update when every requested name is already granted or denied', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    const catalog = buildNoahEsAppConnectionRequestBody()
    const full = {
      patientFields: catalog.patientFields.map((field) => ({ field, access: 'Granted' as const })),
      dataTypes: catalog.dataTypes.map((dataType) => ({ dataType, access: 'Granted' as const })),
      userAccountAccessLevels: [{ accessLevel: 'Advanced', access: 'Granted' as const }],
      controlPatientManagement: 'Granted',
    }
    h.api.getCurrentDataAccess = async () => ({ status: 200, body: full })
    const granted = await h.service.refresh('acme', h.audit)
    expect(granted.operatorStatus).toBe('connected_full')
    expect(granted.grantUpdatePending).toBe(false)
    const updated = await h.service.update('acme', 7, h.audit)
    expect(updated.operatorStatus).toBe('connected_full')
    expect(updated.grantUpdatePending).toBe(true)
    const settled = await h.service.refresh('acme', h.audit)
    expect(settled.operatorStatus).toBe('connected_full')
    expect(settled.grantUpdatePending).toBe(false)
    const deniedOne = {
      ...full,
      patientFields: full.patientFields.map((row) =>
        row.field === 'FirstName' ? { field: row.field, access: 'Denied' as const } : row,
      ),
    }
    const again = await h.service.update('acme', 7, h.audit)
    expect(again.grantUpdatePending).toBe(true)
    h.api.getCurrentDataAccess = async () => ({ status: 200, body: deniedOne })
    const refused = await h.service.refresh('acme', h.audit)
    expect(refused.operatorStatus).toBe('connected_partial')
    expect(refused.grantSummary.denied).toEqual(['FirstName'])
    expect(refused.grantUpdatePending).toBe(false)
  })

  it('keeps a denial list until reconnect, then posts a new idempotency id', async () => {
    const h = harness()
    await h.service.start('acme', 7, GUID_A, h.audit)
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: {
        patientFields: [{ field: 'FirstName', access: 'Granted' }],
      },
    })
    const granted = await h.service.refresh('acme', h.audit)
    expect(granted.operatorStatus).toBe('connected_partial')
    h.api.getCurrentDataAccess = async () => ({
      status: 200,
      body: {
        patientFields: [{ field: 'FirstName', access: 'Denied' }],
      },
    })
    const refused = await h.service.refresh('acme', h.audit)
    expect(refused.operatorStatus).toBe('revoked')
    expect(refused.grantSummary.granted).toEqual([])
    expect(refused.grantSummary.denied).toEqual(['FirstName'])
    const denial = h.store.connections[0]!.grantSnapshotCiphertext
    expect(denial).not.toBeNull()
    const requestsBefore = h.store.requests.length
    const stable = h.posts[0]!.idempotencyKey
    let rejectPost = true
    h.api.appConnectionRequest = async (input) => {
      h.posts.push({
        apiBaseUrl: input.apiBaseUrl,
        tenantId: input.tenantId,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      if (rejectPost) {
        rejectPost = false
        throw new NoahEsUpstreamError(502)
      }
      return {
        appConnectionId: 'app-2',
        appPortalUrl: 'https://portal.example.test/ManageAppConnections/Approve?id=2',
      }
    }
    await expect(h.service.update('acme', 7, h.audit)).rejects.toBeInstanceOf(NoahEsUpstreamError)
    expect(h.store.requests).toHaveLength(requestsBefore)
    expect(h.store.connections[0]!.grantSnapshotCiphertext).toBe(denial)
    expect(h.store.connections[0]!.operatorStatus).toBe('revoked')
    const reconnected = await h.service.update('acme', 7, h.audit)
    expect(reconnected.operatorStatus).toBe('pending_approval')
    expect(reconnected.grantUpdatePending).toBe(false)
    expect(reconnected.grantSummary).toEqual({ granted: [], denied: [], pending: [], missing: [] })
    expect(reconnected.portalUrl).toContain('id=2')
    expect(h.store.connections[0]!.grantSnapshotCiphertext).toBeNull()
    expect(h.posts[1]?.idempotencyKey).toBe(h.posts[2]?.idempotencyKey)
    expect(h.posts[2]?.idempotencyKey).toBe(
      noahEsReconnectIdempotencyKey(h.store.connections[0]!.slug, GUID_A, requestsBefore),
    )
    expect(h.posts[2]?.idempotencyKey).not.toBe(stable)
    expect(h.audits.at(-1)?.outcome).toBe('posted')
    h.api.getCurrentDataAccess = async () => ({ status: 404, body: null })
    const waiting = await h.service.refresh('acme', h.audit)
    expect(waiting.operatorStatus).toBe('pending_approval')
    expect(waiting.grantUpdatePending).toBe(false)
  })
})
