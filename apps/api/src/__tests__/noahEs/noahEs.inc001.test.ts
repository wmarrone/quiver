import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type KeyLike } from 'jose'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { NOAH_ES_SOURCES, ORG_TYPE_BY_KEY } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { routeSunoNoahDataType } from '../../cdr/adapters/suno/sunoNoahDataTypeMap'
import { PlaintextTooLargeError } from '../../services/crypto/EncryptedFieldService'
import {
  applyNoahEsTransition,
  createNoahEsConnectionShell,
  createNoahEsRequestShell,
  NOAH_ES_TOKEN_TTL_MS,
} from '../../services/noahEs/applyNoahEsTransition'
import { allowlistedHttpsUrl } from '../../services/noahEs/allowlist'
import {
  buildNoahEsAppConnectionRequestBody,
  noahEsRequestedGrantNames,
} from '../../services/noahEs/buildNoahEsAppConnectionRequestBody'
import { collectGrantItems } from '../../services/noahEs/grantSnapshot'
import { lookupApprovalToken } from '../../services/noahEs/lookupApprovalToken'
import {
  NoahEsApiClient,
  NoahEsClientCredentialsRejected,
  NoahEsUpstreamError,
  readNoahEsAppConnectionResponse,
  type NoahEsApiClientPort,
} from '../../services/noahEs/NoahEsApiClient'
import { resolveNoahEsJwksUri } from '../../services/noahEs/NoahEsOidcClient'
import type { NoahEsOidcClientPort } from '../../services/noahEs/NoahEsOidcClient'
import {
  NoahEsConflictError,
  NoahEsConnectionService,
  type NoahEsAuditEvent,
  type NoahEsFieldCipher,
} from '../../services/noahEs/noahEsConnectionService'
import {
  NOAH_ES_TOKEN_DUMMY,
  digestsEqual,
  hmacSha256,
  mintUrlSafeToken,
  tokenMaterial,
} from '../../services/noahEs/tokenCrypto'
import { verifyNoahEsIdToken } from '../../services/noahEs/verifyNoahEsIdToken'
import { createNoahEsPublicRouter } from '../../routes/noahEsPublic'
import { MemoryNoahEsStore } from './memoryNoahEsStore'

const PEPPER = 'test-pepper-0123456789abcdef0123456789'
const AUD = ORG_TYPE_BY_KEY.get('aud_practice')!.code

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
  portalUrl?: string
  cannotApprove?: boolean
}) {
  const store = new MemoryNoahEsStore()
  store.orgs.push({ id: 2, slug: 'acme', name: 'Acme Hearing', type: AUD })
  const oidcCalls = { authorize: 0, exchange: 0, verify: 0 }
  const posts: Array<{ body: unknown; idempotencyKey: string }> = []
  const audits: NoahEsAuditEvent[] = []
  const oidc: NoahEsOidcClientPort = {
    async buildAuthorizeUrl(input) {
      oidcCalls.authorize += 1
      return `https://idp.example.test/authorize?state=${encodeURIComponent(input.state)}&client_id=cid`
    },
    async exchangeCode() {
      oidcCalls.exchange += 1
      return { idToken: 'id-token' }
    },
    async verifyIdToken(_token, nonce) {
      oidcCalls.verify += 1
      const expected = store.requests.find((row) => row.oidcNonceHash != null)?.oidcNonceHash
      if (
        nonce?.expectedHash == null ||
        expected == null ||
        !digestsEqual(nonce.expectedHash, expected)
      ) {
        throw new Error('nonce')
      }
      return { tenantId: 'ten-1', apiBaseUrl: 'https://api.example.test/base' }
    },
  }
  const api: NoahEsApiClientPort = {
    async appConnectionRequest(input) {
      posts.push({ body: input.body, idempotencyKey: input.idempotencyKey })
      if (opts?.failClientCredentials) {
        throw new NoahEsClientCredentialsRejected()
      }
      const parsed = readNoahEsAppConnectionResponse({
        appConnectionId: 'app-1',
        appPortalUrl: opts?.portalUrl ?? 'https://portal.example.test/approve',
        currentUserCanApproveRequests: opts?.cannotApprove === true ? false : true,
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
    oidc,
    api,
    pepper: async () => PEPPER,
    config: {
      idpHosts: ['idp.example.test'],
      apiHosts: ['api.example.test'],
      portalHosts: ['portal.example.test'],
      redirectUri: 'https://api.quiver.test/noah-es/oidc/callback',
      spaBaseUrl: 'https://app.quiver.test',
    },
  })
  const audit = async (event: NoahEsAuditEvent) => {
    audits.push(event)
  }
  return { store, service, oidc, oidcCalls, posts, audits, audit, api }
}

async function openContinue(h: ReturnType<typeof harness>) {
  const minted = await h.service.mint('acme', 7, h.audit)
  const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
  const landing = await h.service.landing(token, '203.0.113.4')
  if (!landing.ok) {
    throw new Error('landing failed')
  }
  const continued = await h.service.continueApproval(
    token,
    landing.body.continueNonce,
    '203.0.113.4',
    h.audit,
  )
  if (!continued.ok) {
    throw new Error('continue failed')
  }
  const state = new URL(continued.redirectUrl).searchParams.get('state') ?? ''
  return { token, state, landing, continued }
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
    expect(migration).toContain('DROP TABLE IF EXISTS \\`noah_es_connection\\`')
  })

  it('mints a 32-byte token, stores only the HMAC, and 409s when connected', async () => {
    const h = harness()
    const minted = await h.service.mint('acme', 7, h.audit)
    const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    expect(minted.url).toBe(`https://app.quiver.test/noah-es/approve/${token}`)
    const row = h.store.requests[0]!
    expect(row.tokenHash?.equals(hmacSha256(PEPPER, Buffer.from(token, 'base64url')))).toBe(true)
    expect(JSON.stringify(row)).not.toContain(token)
    const status = await h.service.getOperatorStatus('acme', h.audit)
    expect(JSON.stringify(status)).not.toContain(token)
    expect(status).not.toHaveProperty('url')
    const again = await h.service.mint('acme', 7, h.audit)
    const firstLookup = await h.service.landing(token, '203.0.113.8')
    expect(firstLookup.ok).toBe(false)
    expect(again.url).not.toContain(token)
    const connection = h.store.connections[0]!
    const latest = h.store.requests.find((item) => item.tokenHash != null)!
    applyNoahEsTransition(connection, latest, {
      kind: 'grant',
      items: [...noahEsRequestedGrantNames()].map((name) => ({
        name,
        status: 'Granted' as const,
      })),
      priorHadGranted: false,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('connected_full')
    await expect(h.service.mint('acme', 7, h.audit)).rejects.toBeInstanceOf(NoahEsConflictError)
    expect(h.audits.some((event) => JSON.stringify(event).includes(token))).toBe(false)
    expect(h.audits[0]?.action).toBe('noah_es.link.mint')
  })

  it('keeps landing GET free of status changes and HIMSA calls (B4)', async () => {
    const h = harness()
    const minted = await h.service.mint('acme', 7, h.audit)
    const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
    const row = h.store.requests[0]!
    const connection = h.store.connections[0]!
    const before = {
      tokenState: row.tokenState,
      operatorStatus: connection.operatorStatus,
      openedAt: row.openedAt,
      nonce: row.continueNonceHash,
    }
    const landing = await h.service.landing(token, '203.0.113.9')
    expect(landing.ok).toBe(true)
    expect(row.tokenState).toBe(before.tokenState)
    expect(connection.operatorStatus).toBe(before.operatorStatus)
    expect(row.openedAt).toBe(before.openedAt)
    expect(row.continueNonceHash).not.toBe(before.nonce)
    expect(h.oidcCalls).toEqual({ authorize: 0, exchange: 0, verify: 0 })
    expect(h.posts).toHaveLength(0)
  })

  it('HMACs a dummy before branching and returns one failure shape (B5, C5)', async () => {
    const h = harness()
    const seen: Buffer[] = []
    const original = h.store.findRequestByTokenHash.bind(h.store)
    h.store.findRequestByTokenHash = async (hash) => {
      seen.push(Buffer.from(hash))
      return original(hash)
    }
    const short = await lookupApprovalToken(
      { pepper: PEPPER, store: h.store, now: new Date(), ip: '198.51.100.2' },
      'short',
    )
    expect(short).toEqual({ ok: false })
    expect(seen[0]?.equals(hmacSha256(PEPPER, NOAH_ES_TOKEN_DUMMY))).toBe(true)
    const minted = await h.service.mint('acme', 7, h.audit)
    const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
    const live = await lookupApprovalToken(
      { pepper: PEPPER, store: h.store, now: new Date(), ip: '198.51.100.3' },
      token,
    )
    expect(live.ok).toBe(true)
    const app = express()
    app.use(express.json())
    app.use(
      '/noah-es',
      createNoahEsPublicRouter(h.service, {} as DataSource, async () => {}),
    )
    const bad = await request(app).get('/noah-es/approve/nope')
    const livePage = await request(app).get(`/noah-es/approve/${token}`)
    expect(bad.status).toBe(404)
    expect(livePage.status).toBe(200)
    expect(livePage.body.practiceName).toBe('Acme Hearing')
    expect(JSON.stringify(livePage.body)).not.toMatch(/tenant|grantSummary/)
    expect(JSON.stringify(bad.body).toLowerCase()).not.toMatch(/feature|noah|expired/)
    expect(bad.headers['set-cookie']).toBeUndefined()
    expect(bad.headers['referrer-policy']).toBe('no-referrer')
  })

  it('posts DoNotRequest once, skips a bad portal, and discards the interactive token', async () => {
    const h = harness()
    const opened = await openContinue(h)
    expect(h.oidcCalls.authorize).toBe(1)
    expect(new URL(opened.continued.redirectUrl).hostname).toBe('idp.example.test')
    const badState = await h.service.oidcCallback('code', 'not-the-state', h.audit)
    expect(badState.ok).toBe(false)
    expect(h.oidcCalls.exchange).toBe(0)
    const done = await h.service.oidcCallback('code-1', opened.state, h.audit)
    expect(done.ok).toBe(true)
    if (done.ok) {
      expect(new URL(done.redirectUrl).hostname).toBe('portal.example.test')
    }
    expect(h.posts).toHaveLength(1)
    expect(h.posts[0]?.body).toMatchObject({ controlPatientManagement: 'DoNotRequest' })
    expect(h.posts[0]?.idempotencyKey).toBe(h.store.requests[0]?.idempotencyKey)
    expect(h.store.connections[0]?.tenantId).toBe('ten-1')
    expect(h.store.connections[0]?.apiBaseUrl).toBe('https://api.example.test/base')
    const replay = await h.service.oidcCallback('code-2', opened.state, h.audit)
    expect(replay.ok).toBe(true)
    expect(h.posts).toHaveLength(1)
    expect(JSON.stringify(h.store.connections)).not.toContain('interactive-secret')
    expect(JSON.stringify(h.store.requests)).not.toContain('interactive-secret')
    expect(JSON.stringify(h.audits)).not.toContain('interactive-secret')
  })

  it('does not persist claims or call App Connection when id_token verification fails (PC1)', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    const jwk = await exportJWK(publicKey)
    const jwks = createLocalJWKSet({ keys: [{ ...jwk, alg: 'RS256', kid: 'k' }] })
    const other = await generateKeyPair('RS256')
    const issuer = 'https://idp.example.test'
    const audience = 'client-1'
    async function sign(key: KeyLike, aud: string, exp: string | number) {
      return new SignJWT({ tenantid: 'forged-tenant', api: 'https://api.example.test/base' })
        .setProtectedHeader({ alg: 'RS256', kid: 'k' })
        .setIssuer(issuer)
        .setAudience(aud)
        .setExpirationTime(exp)
        .sign(key)
    }
    const forged = await sign(other.privateKey, audience, '5m')
    const wrongAud = await sign(privateKey, 'other-client', '5m')
    const expired = await sign(privateKey, audience, Math.floor(Date.now() / 1000) - 3600)
    for (const idToken of [forged, wrongAud, expired]) {
      const h = harness()
      const verifying: NoahEsOidcClientPort = {
        async buildAuthorizeUrl(input) {
          return `https://idp.example.test/authorize?state=${encodeURIComponent(input.state)}`
        },
        async exchangeCode() {
          return { idToken }
        },
        verifyIdToken: (token) => verifyNoahEsIdToken(token, { issuer, audience, jwks }),
      }
      const posts: unknown[] = []
      const service = new NoahEsConnectionService({
        store: h.store,
        cipher: cipher(),
        oidc: verifying,
        api: {
          async appConnectionRequest(input) {
            posts.push(input)
            return { appConnectionId: 'x', appPortalUrl: 'https://portal.example.test/a' }
          },
          async getCurrentDataAccess() {
            return { status: 404, body: null }
          },
        },
        pepper: async () => PEPPER,
        config: {
          idpHosts: ['idp.example.test'],
          apiHosts: ['api.example.test'],
          portalHosts: ['portal.example.test'],
          redirectUri: 'https://api.quiver.test/noah-es/oidc/callback',
          spaBaseUrl: 'https://app.quiver.test',
        },
      })
      const minted = await service.mint('acme', 1, async () => {})
      const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
      const landing = await service.landing(token, '203.0.113.10')
      if (!landing.ok) throw new Error('landing')
      const continued = await service.continueApproval(
        token,
        landing.body.continueNonce,
        '203.0.113.10',
        async () => {},
      )
      if (!continued.ok) throw new Error('continue')
      const state = new URL(continued.redirectUrl).searchParams.get('state') ?? ''
      const result = await service.oidcCallback('c', state, async () => {})
      expect(result.ok).toBe(false)
      expect(posts).toHaveLength(0)
      expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
      expect(h.store.connections[0]?.apiBaseUrl ?? null).toBeNull()
    }
    const called = { n: 0 }
    await expect(
      verifyNoahEsIdToken('header.payload.sig', {
        issuer: '',
        audience: 'client-1',
        jwks: () => {
          called.n += 1
          throw new Error('jwks fetched')
        },
      }),
    ).rejects.toThrow()
    expect(called.n).toBe(0)
    expect(NOAH_ES_TOKEN_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000)
    expect(createHash('sha256').update('x').digest('base64url').length).toBeGreaterThan(0)
  })

  it('does not retry a rejected system token with the login access token', async () => {
    const h = harness({ failClientCredentials: true })
    const opened = await openContinue(h)
    const done = await h.service.oidcCallback('code', opened.state, h.audit)
    expect(done.ok).toBe(false)
    expect(h.posts).toHaveLength(1)
    expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
    expect(h.store.connections[0]?.apiBaseUrl ?? null).toBeNull()
    expect(h.store.connections[0]?.appConnectionId ?? null).toBeNull()
    expect(h.store.connections[0]?.operatorStatus).toBe('link_issued')
    expect(h.store.connections[0]?.lastFailureCode).toBe('client_credentials_rejected')
    expect(h.store.requests[0]?.tokenState).not.toBe('pending_himsa')
    const status = await h.service.getOperatorStatus('acme', h.audit)
    expect(status.lastFailure).toBe('client_credentials_rejected')
    expect(JSON.stringify(status)).not.toContain('interactive')
    const again = await h.service.landing(opened.token, '203.0.113.9')
    if (!again.ok) throw new Error('landing')
    const continued = await h.service.continueApproval(
      opened.token,
      again.body.continueNonce,
      '203.0.113.9',
      h.audit,
    )
    if (!continued.ok) throw new Error('continue')
    const state = new URL(continued.redirectUrl).searchParams.get('state') ?? ''
    await h.service.oidcCallback('code-2', state, h.audit)
    expect(h.posts).toHaveLength(2)
    expect(h.posts[1]?.idempotencyKey).toBe(h.posts[0]?.idempotencyKey)
  })

  it('does not follow a non-allowlisted AppPortalUrl (C8)', async () => {
    const h = harness({ portalUrl: 'https://evil.example/phish' })
    const opened = await openContinue(h)
    const done = await h.service.oidcCallback('code', opened.state, h.audit)
    expect(done.ok).toBe(false)
    expect(h.store.requests[0]?.appPortalUrl ?? null).toBeNull()
    expect(h.store.connections[0]?.appConnectionId ?? null).toBeNull()
    expect(h.store.connections[0]?.tenantId ?? null).toBeNull()
    expect(h.store.connections[0]?.apiBaseUrl ?? null).toBeNull()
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
    const stateMachine = [
      'noahEsConnectionService.ts',
      'lookupApprovalToken.ts',
      'applyNoahEsTransition.ts',
    ]
    for (const name of stateMachine) {
      const text = readFileSync(path.join(root, 'services/noahEs', name), 'utf8')
      expect(text).not.toMatch(/\bfetch\s*\(/)
    }
    for (const name of ['NoahEsOidcClient.ts', 'NoahEsApiClient.ts', 'NoahEsPlatformSecret.ts']) {
      const text = readFileSync(path.join(root, 'services/noahEs', name), 'utf8')
      expect(text).not.toContain('process.env')
    }
  })

  it('sends Referrer-Policy on continue and callback redirects (PC3)', async () => {
    const h = harness()
    const app = express()
    app.use(express.json())
    app.use(express.urlencoded({ extended: false }))
    app.use(
      '/noah-es',
      createNoahEsPublicRouter(h.service, {} as DataSource, async () => {}),
    )
    const minted = await h.service.mint('acme', 3, h.audit)
    const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
    const landing = await request(app).get(`/noah-es/approve/${token}`)
    expect(landing.status).toBe(200)
    expect(landing.headers['referrer-policy']).toBe('no-referrer')
    expect(landing.body.practiceName).toBe('Acme Hearing')
    expect(JSON.stringify(landing.body)).not.toMatch(/tenant|client_id|grantSummary|interactive/)
    const continued = await request(app)
      .post(`/noah-es/approve/${token}/continue`)
      .type('form')
      .send({
        nonce: landing.body.continueNonce,
        portalUrl: 'https://evil.example',
        tenantId: 'pasted',
      })
      .redirects(0)
    expect(continued.status).toBe(302)
    expect(continued.headers['referrer-policy']).toBe('no-referrer')
    expect(continued.headers.location).toContain('https://idp.example.test/')
    expect(continued.headers.location).not.toContain('evil.example')
    expect(continued.headers['set-cookie']).toBeUndefined()
    const state = new URL(continued.headers.location!).searchParams.get('state')
    const callback = await request(app)
      .get('/noah-es/oidc/callback')
      .query({ code: 'abc', state })
      .redirects(0)
    expect(callback.status).toBe(302)
    expect(callback.headers['referrer-policy']).toBe('no-referrer')
    expect(callback.headers.location).toContain('https://portal.example.test/')
  })

  it('leaves a pending connection pending on 404 and revokes after a granted snapshot', async () => {
    const h = harness()
    const opened = await openContinue(h)
    await h.service.oidcCallback('code', opened.state, h.audit)
    const api: NoahEsApiClientPort = {
      async appConnectionRequest() {
        throw new Error('not used')
      },
      async getCurrentDataAccess() {
        return { status: 404, body: null }
      },
    }
    const runtime = {
      idpHosts: ['idp.example.test'],
      apiHosts: ['api.example.test'],
      portalHosts: ['portal.example.test'],
      redirectUri: 'https://api.quiver.test/noah-es/oidc/callback',
      spaBaseUrl: 'https://app.quiver.test',
    }
    const pendingCipher = cipher()
    const pendingService = new NoahEsConnectionService({
      store: h.store,
      cipher: pendingCipher,
      oidc: {
        async buildAuthorizeUrl() {
          return 'https://idp.example.test/authorize'
        },
        async exchangeCode() {
          return { idToken: 'id' }
        },
        async verifyIdToken() {
          return { tenantId: 'ten-1', apiBaseUrl: 'https://api.example.test/base' }
        },
      },
      api,
      pepper: async () => PEPPER,
      config: runtime,
    })
    const still = await pendingService.refresh('acme', h.audit)
    expect(still.operatorStatus).toBe('pending_approval')
    const connection = h.store.connections[0]!
    const request = h.store.requests.find((row) => row.tokenState === 'pending_himsa')!
    applyNoahEsTransition(connection, request, {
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
      oidc: {
        async buildAuthorizeUrl() {
          return 'https://idp.example.test/authorize'
        },
        async exchangeCode() {
          return { idToken: 'id' }
        },
        async verifyIdToken() {
          return { tenantId: 'ten-1', apiBaseUrl: 'https://api.example.test/base' }
        },
      },
      api,
      pepper: async () => PEPPER,
      config: runtime,
    })
    const revoked = await revokeService.refresh('acme', h.audit)
    expect(revoked.operatorStatus).toBe('revoked')
  })

  it('rejects an id_token whose nonce does not match and does not call App Connection', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    const jwk = await exportJWK(publicKey)
    const jwks = createLocalJWKSet({ keys: [{ ...jwk, alg: 'RS256', kid: 'k' }] })
    const minted = mintUrlSafeToken()
    const token = await new SignJWT({
      tenantid: 'ten-1',
      api: 'https://api.example.test/base',
      nonce: minted.raw,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .setIssuer('https://idp.example.test')
      .setAudience('client-1')
      .setExpirationTime('5m')
      .sign(privateKey)
    const accepted = await verifyNoahEsIdToken(token, {
      issuer: 'https://idp.example.test',
      audience: 'client-1',
      jwks,
      nonce: { pepper: PEPPER, expectedHash: hmacSha256(PEPPER, minted.bytes) },
    })
    expect(accepted.tenantId).toBe('ten-1')
    const other = mintUrlSafeToken()
    await expect(
      verifyNoahEsIdToken(token, {
        issuer: 'https://idp.example.test',
        audience: 'client-1',
        jwks,
        nonce: { pepper: PEPPER, expectedHash: hmacSha256(PEPPER, other.bytes) },
      }),
    ).rejects.toThrow()
    const h = harness()
    const opened = await openContinue(h)
    const request = h.store.requests[0]
    const original = request?.oidcNonceHash
    if (request == null || original == null) {
      throw new Error('missing nonce hash')
    }
    request.oidcNonceHash = hmacSha256(PEPPER, other.bytes)
    let verified = false
    h.oidc.verifyIdToken = async (_token, nonce) => {
      verified = true
      if (nonce?.expectedHash == null || !digestsEqual(nonce.expectedHash, original)) {
        throw new Error('nonce')
      }
      return { tenantId: 'ten-1', apiBaseUrl: 'https://api.example.test/base' }
    }
    const postsBefore = h.posts.length
    const result = await h.service.oidcCallback('code', opened.state, h.audit)
    expect(verified).toBe(true)
    expect(result.ok).toBe(false)
    expect(h.posts.length).toBe(postsBefore)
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
    const request = createNoahEsRequestShell({
      connectionId: 1,
      orgId: 2,
      tokenHash: Buffer.alloc(32, 1),
      tokenExpiresAt: new Date(Date.now() + 1000),
    })
    applyNoahEsTransition(connection, request, {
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
    applyNoahEsTransition(connection, request, {
      kind: 'grant',
      items: onlyFirst,
      priorHadGranted: false,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('connected_partial')
    const deniedAndMissing = collectGrantItems({
      PatientFields: [{ Field: 'FirstName', Access: 'Denied' }],
    })
    applyNoahEsTransition(connection, request, {
      kind: 'grant',
      items: deniedAndMissing,
      priorHadGranted: false,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('denied')
    expect(request.tokenState).toBe('denied')
    applyNoahEsTransition(connection, request, {
      kind: 'grant',
      items: deniedAndMissing,
      priorHadGranted: true,
      now: new Date(),
    })
    expect(connection.operatorStatus).toBe('revoked')
    expect(request.tokenState).toBe('revoked')
    const partial = collectGrantItems({
      patientFields: [
        { field: 'FirstName', access: 'Granted' },
        { field: 'LastName', access: 'Denied' },
        { field: 'BirthDate', access: 'PendingApproval' },
      ],
    })
    expect(partial.map((item) => item.status)).toEqual(['Granted', 'Denied', 'PendingApproval'])
    expect(collectGrantItems({ items: [{ status: 'Granted', name: 'FirstName' }] })).toEqual([])
  })

  it('redirects when the service token cannot approve, and refuses a non-allowlisted token URL', async () => {
    const h = harness({ cannotApprove: true })
    const opened = await openContinue(h)
    const done = await h.service.oidcCallback('code', opened.state, h.audit)
    expect(done.ok).toBe(true)
    if (done.ok) {
      expect(new URL(done.redirectUrl).hostname).toBe('portal.example.test')
    }
    expect(h.store.connections[0]?.operatorStatus).toBe('pending_approval')
    const minted = await h.service.mint('acme', 7, h.audit)
    const live = h.store.requests[h.store.requests.length - 1]
    if (live == null) {
      throw new Error('missing request')
    }
    live.idempotencyKey = null
    const token = minted.url.slice(minted.url.lastIndexOf('/') + 1)
    const landing = await h.service.landing(token, '203.0.113.9')
    expect(landing.ok).toBe(true)
    if (!landing.ok) {
      return
    }
    const continued = await h.service.continueApproval(
      token,
      landing.body.continueNonce,
      '203.0.113.9',
      h.audit,
    )
    expect(continued.ok).toBe(true)
    expect(live.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    const client = new NoahEsApiClient({
      secrets: {} as never,
      envName: 'test',
      tokenUrl: 'https://evil.example/connect/token',
      idpHosts: ['idp.example.test'],
    })
    await expect(
      client.getCurrentDataAccess({ apiBaseUrl: 'https://api.example.test', tenantId: 'ten' }),
    ).rejects.toBeInstanceOf(NoahEsUpstreamError)
    await expect(
      resolveNoahEsJwksUri('https://evil.example/.well-known/openid-configuration', [
        'idp.example.test',
      ]),
    ).rejects.toThrow(/allowlisted/)
    await expect(
      resolveNoahEsJwksUri('https://evil.example/jwks', ['idp.example.test']),
    ).rejects.toThrow(/allowlisted/)
  })
})

describe('token material', () => {
  it('uses the dummy for a value that is not 32 bytes', () => {
    expect(tokenMaterial('abc')).toBe(NOAH_ES_TOKEN_DUMMY)
  })
})
