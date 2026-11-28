import type { NextFunction, Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AccessTokenVerificationError } from '../../services/cognito/CognitoAccessTokenVerifier'
import { AssistantGrantService } from '../../services/assistant/AssistantGrantService'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { MemoryAssistantUnitOfWork } from '../../__tests__/support/memoryAssistantStore'
import { createComposedRequest } from '../../mcp/composeRequest'
import { PROBLEM_TYPES } from '../problemJson'
import { AssistantBearerAuthenticator } from '../assistantBearer'

vi.mock('../../services/users/UserOrgMembershipService', () => ({
  resolveHomeOrgForUser: vi.fn(),
}))

vi.mock('../../services/authz/resolveNonclinicalScope', () => ({
  attachNonclinicalScope: vi.fn(async () => undefined),
}))

import { resolveHomeOrgForUser } from '../../services/users/UserOrgMembershipService'

const CLIENT = 'assistant-client'

function mockRes() {
  const res = {
    headersSent: false,
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, unknown>,
    status(code: number) {
      this.statusCode = code
      return this
    },
    type() {
      return this
    },
    json(body: unknown) {
      this.body = body
      this.headersSent = true
      return this
    },
    setHeader(name: string, value: unknown) {
      this.headers[name.toLowerCase()] = value
      return this
    },
  }
  return res
}

function mockReq(overrides: Record<string, unknown> = {}) {
  return {
    method: 'GET',
    baseUrl: '/api',
    path: '/org-profile',
    headers: { authorization: 'Bearer good' },
    ip: '203.0.113.10',
    ...overrides,
  } as unknown as Request
}

describe('AssistantBearerAuthenticator', () => {
  const audits: Array<{ action: string; details: Record<string, unknown> }> = []
  let user: Record<string, unknown> | null
  let home: {
    orgId: number
    orgSlug: string
    orgType: number
    isPracticeGroup: boolean
    isAdmin: boolean
    isProvider: boolean
  } | null
  let forced:
    | { kind: 'ok'; home: NonNullable<typeof home> }
    | { kind: 'miss' }
    | { kind: 'no_principal' }
    | null
  let grants: AssistantGrantService
  let authenticator: AssistantBearerAuthenticator
  let flag = true
  const limiter = new MemoryAssistantLimiter()

  beforeEach(async () => {
    audits.length = 0
    flag = true
    user = {
      id: 7,
      orgId: 3,
      cognitoSub: 'sub-1',
      deactivatedAt: null,
      email: 'ada@example.com',
    }
    home = {
      orgId: 3,
      orgSlug: 'practice',
      orgType: 1,
      isPracticeGroup: false,
      isAdmin: false,
      isProvider: false,
    }
    forced = null
    vi.mocked(resolveHomeOrgForUser).mockImplementation(async () => {
      if (forced != null) return forced
      return home == null ? { kind: 'no_principal' as const } : { kind: 'ok' as const, home }
    })
    const uow = new MemoryAssistantUnitOfWork()
    const cipher = {
      async encrypt(_p: string, subject: string, plaintext: string) {
        return `enc:${subject}:${plaintext}`
      },
      async decrypt(_p: string, _subject: string, ciphertext: string) {
        const marker = ':enc:'
        void marker
        const idx = ciphertext.lastIndexOf(':')
        return ciphertext.slice(idx + 1)
      },
    }
    grants = new AssistantGrantService(uow, cipher, async () => undefined)
    await grants.installOn(uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'ada',
      cognitoRefresh: 'cog',
      cognitoOriginJti: 'origin-1',
    })
    const dataSource = {
      getRepository: () => ({
        findOne: async () => user,
      }),
    }
    authenticator = new AssistantBearerAuthenticator({
      dataSource: dataSource as never,
      verifier: {
        verify: async (token: string) => {
          if (token === 'bad') throw new AccessTokenVerificationError('bad_token')
          if (token === 'scope') throw new AccessTokenVerificationError('wrong_scope')
          if (token === 'client') throw new AccessTokenVerificationError('wrong_client')
          if (token === 'plain') throw new Error('verifier blew up')
          if (token === 'stale') {
            return {
              sub: 'sub-1',
              clientId: CLIENT,
              originJti: 'other',
              iat: 1,
              username: 'ada',
              scope: 'openid quiver/api.read',
            }
          }
          if (token === 'iat') {
            return {
              sub: 'sub-1',
              clientId: CLIENT,
              originJti: null,
              iat: Math.floor(Date.now() / 1000),
              username: 'ada',
              scope: 'openid quiver/api.read',
            }
          }
          return {
            sub: 'sub-1',
            clientId: CLIENT,
            originJti: 'origin-1',
            iat: Math.floor(Date.now() / 1000),
            username: 'ada',
            scope: 'openid quiver/api.read',
          }
        },
      } as never,
      grants,
      oauthClientId: CLIENT,
      flagOn: async () => flag,
      limiter,
      resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource',
      audit: async (_req, event) => {
        audits.push({ action: event.action, details: event.details })
      },
    })
  })

  async function run(req: Request, surface: 'read' | 'mcp' = 'read') {
    const res = mockRes()
    let nexted = false
    const next: NextFunction = () => {
      nexted = true
    }
    await authenticator.authenticate(req, res as unknown as Response, next, { surface })
    return { res, nexted }
  }

  it('writes assistant.api for a direct allowlisted read and nothing for a composed call', async () => {
    const direct = await run(mockReq())
    expect(direct.nexted).toBe(true)
    expect(direct.res.statusCode).toBe(200)
    expect(audits.map((row) => row.action)).toEqual(['assistant.api'])
    const principal = (mockReq() as Request).principal
    void principal
    const composed = createComposedRequest({
      url: '/api/org-profile',
      authorization: 'Bearer good',
      remoteAddress: '203.0.113.50',
      xOrgContext: 'practice',
    })
    composed.req.method = 'GET'
    Object.assign(composed.req, { baseUrl: '/api', path: '/org-profile' })
    audits.length = 0
    const inner = await run(composed.req, 'read')
    expect(inner.nexted).toBe(true)
    expect(inner.res.body).toBeUndefined()
    expect(audits).toEqual([])
    expect(composed.req.principal?.authn).toMatchObject({ via: 'mcp', method: 'assistant_bearer' })
    expect(composed.req.principal?.actingAsUserId).toBeNull()
  })

  it('rejects an allowlist miss before verification and without an audit row', async () => {
    audits.length = 0
    const miss = await run(mockReq({ path: '/me/assistant-grant' }))
    expect(miss.res.statusCode).toBe(401)
    expect(miss.nexted).toBe(false)
    expect(audits).toEqual([])
    const head = await run(mockReq({ method: 'HEAD' }))
    expect(head.res.statusCode).toBe(401)
    const slash = await run(mockReq({ path: '/org-profile/' }))
    expect(slash.res.statusCode).toBe(401)
    const oddCase = await run(mockReq({ path: '/Org-profile' }))
    expect(oddCase.res.statusCode).toBe(401)
    expect(audits).toEqual([])
  })

  it('rejects a direct KPI history token and accepts the same path when it is composed', async () => {
    audits.length = 0
    const direct = await run(mockReq({ baseUrl: '/api/vcp', path: '/kpi-history' }))
    expect(direct.res.statusCode).toBe(401)
    expect(direct.nexted).toBe(false)
    const slash = await run(mockReq({ baseUrl: '/api/vcp', path: '/kpi-history/' }))
    expect(slash.res.statusCode).toBe(401)
    const oddCase = await run(mockReq({ baseUrl: '/api/vcp', path: '/KPI-history' }))
    expect(oddCase.res.statusCode).toBe(401)
    const posted = await run(mockReq({ method: 'POST', baseUrl: '/api/vcp', path: '/kpi-history' }))
    expect(posted.res.statusCode).toBe(401)
    const tree = await run(mockReq({ baseUrl: '/api/vcp', path: '/kpi-history/tree' }))
    expect(tree.res.statusCode).toBe(401)
    expect(audits).toEqual([])
    const composed = createComposedRequest({
      url: '/api/vcp/kpi-history',
      authorization: 'Bearer good',
      remoteAddress: '203.0.113.50',
    })
    composed.req.method = 'GET'
    Object.assign(composed.req, { baseUrl: '/api/vcp', path: '/kpi-history' })
    const inner = await run(composed.req, 'read')
    expect(inner.nexted).toBe(true)
  })

  it('allowlists GET /api/definitions and rejects a slash, a different case, and HEAD', async () => {
    const allowed = await run(mockReq({ path: '/definitions' }))
    expect(allowed.nexted).toBe(true)
    const slash = await run(mockReq({ path: '/definitions/' }))
    expect(slash.res.statusCode).toBe(401)
    expect(slash.nexted).toBe(false)
    const oddCase = await run(mockReq({ path: '/Definitions' }))
    expect(oddCase.res.statusCode).toBe(401)
    const head = await run(mockReq({ method: 'HEAD', path: '/definitions' }))
    expect(head.res.statusCode).toBe(401)
  })

  it('fails closed for a platform home org on every call', async () => {
    home = {
      orgId: 1,
      orgSlug: 'platform',
      orgType: PLATFORM_ORG_TYPE_CODE,
      isPracticeGroup: false,
      isAdmin: true,
      isProvider: false,
    }
    const result = await run(mockReq())
    expect(result.res.statusCode).toBe(401)
    expect(result.nexted).toBe(false)
    expect(audits.at(-1)).toMatchObject({
      action: 'LOGIN_FAILURE',
      details: { via: 'assistant_bearer', reason: 'operator_not_allowed', oauthClientId: CLIENT },
    })
  })

  it('audits verified denials and dedupes bad_token', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    flag = false
    const off = await run(mockReq({ ip: '203.0.113.1', headers: { authorization: 'Bearer good' } }))
    expect(off.res.statusCode).toBe(401)
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'flag_off' })
    flag = true
    user = null
    const unknown = await run(mockReq({ ip: '203.0.113.2' }))
    expect(unknown.res.body).toMatchObject({ status: 401 })
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'user_unknown' })
    user = { id: 7, orgId: 3, deactivatedAt: new Date(), email: 'ada@example.com' }
    await run(mockReq({ ip: '203.0.113.3' }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'user_deactivated' })
    user = { id: 8, orgId: 3, deactivatedAt: null, email: 'other@example.com' }
    await run(mockReq({ ip: '203.0.113.4' }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'grant_revoked' })
    user = { id: 7, orgId: 3, deactivatedAt: null, email: 'ada@example.com' }
    await run(mockReq({ ip: '203.0.113.5', headers: { authorization: 'Bearer stale' } }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'stale_token' })
    home = null
    await run(mockReq({ ip: '203.0.113.6', headers: { authorization: 'Bearer iat' } }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'org_deactivated' })
    home = {
      orgId: 3,
      orgSlug: 'practice',
      orgType: 1,
      isPracticeGroup: false,
      isAdmin: false,
      isProvider: false,
    }
    await run(mockReq({ ip: '203.0.113.7', headers: { authorization: 'Bearer scope' } }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'wrong_scope' })
    await run(mockReq({ ip: '203.0.113.8', headers: { authorization: 'Bearer client' } }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'wrong_client' })
    await run(mockReq({ ip: '203.0.113.9', headers: { authorization: 'Bearer plain' } }))
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'bad_token' })
    const before = audits.length
    await run(mockReq({ ip: '198.51.100.9', headers: { authorization: 'Bearer bad' } }))
    await run(mockReq({ ip: '198.51.100.9', headers: { authorization: 'Bearer bad' } }))
    const badRows = audits.slice(before).filter((row) => row.details['reason'] === 'bad_token')
    expect(badRows).toHaveLength(1)
    expect(info).toHaveBeenCalledWith(
      expect.stringContaining('assistant_bearer_bad_token_suppressed'),
    )
    info.mockRestore()
  })

  it('rate limits before audit and requires a bearer token on MCP', async () => {
    const denying = new AssistantBearerAuthenticator({
      dataSource: { getRepository: () => ({ findOne: async () => user }) } as never,
      verifier: {
        verify: async () => {
          throw new Error('should not verify')
        },
      } as never,
      grants,
      oauthClientId: CLIENT,
      flagOn: async () => true,
      limiter: { allow: async (bucket: string) => !bucket.startsWith('ip:') },
      resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource',
      audit: async (_req, event) => {
        audits.push({ action: event.action, details: event.details })
      },
    })
    const res = mockRes()
    await denying.authenticate(mockReq(), res as unknown as Response, () => undefined, {
      surface: 'read',
    })
    expect(res.statusCode).toBe(429)
    expect(audits.filter((row) => row.action === 'LOGIN_FAILURE')).toEqual([])
    const blank = await run(mockReq({ headers: { authorization: 'Bearer   ' } }), 'mcp')
    expect(blank.res.statusCode).toBe(401)
    const missing = await run(mockReq({ headers: {} }), 'mcp')
    expect(missing.res.statusCode).toBe(401)
    expect(String(missing.res.headers['www-authenticate'])).toContain('resource_metadata')
    const userLimited = new AssistantBearerAuthenticator({
      dataSource: { getRepository: () => ({ findOne: async () => user }) } as never,
      verifier: {
        verify: async () => ({
          sub: 'sub-1',
          clientId: CLIENT,
          originJti: 'origin-1',
          iat: Math.floor(Date.now() / 1000),
          username: 'ada',
          scope: 'openid quiver/api.read',
        }),
      } as never,
      grants,
      oauthClientId: CLIENT,
      flagOn: async () => true,
      limiter: { allow: async (bucket: string) => !bucket.startsWith('user:mcp:') },
      resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource',
      audit: async () => undefined,
    })
    const limited = mockRes()
    let nexted = false
    await userLimited.authenticate(
      mockReq(),
      limited as unknown as Response,
      () => {
        nexted = true
      },
      { surface: 'mcp' },
    )
    expect(nexted).toBe(true)
    expect(limited.statusCode).not.toBe(429)
  })

  function composedOrgProfile(actingOrgId: number | null) {
    const composed = createComposedRequest({
      url: '/api/org-profile',
      authorization: 'Bearer good',
      remoteAddress: '203.0.113.50',
      actingOrgId,
    })
    composed.req.method = 'GET'
    Object.assign(composed.req, { baseUrl: '/api', path: '/org-profile' })
    return composed.req
  }

  it('returns active-org-unavailable for a composed miss, a dead membership, and a mismatched marker', async () => {
    for (const next of [
      { kind: 'miss' as const },
      { kind: 'no_principal' as const },
      {
        kind: 'ok' as const,
        home: {
          orgId: 99,
          orgSlug: 'other',
          orgType: 1,
          isPracticeGroup: false,
          isAdmin: false,
          isProvider: false,
        },
      },
    ]) {
      forced = next
      const result = await run(composedOrgProfile(9), 'read')
      expect(result.nexted).toBe(false)
      expect(result.res.statusCode).toBe(403)
      expect(result.res.body).toMatchObject({
        type: PROBLEM_TYPES.activeOrgUnavailable,
        title: 'Active organization no longer available',
        status: 403,
      })
    }
  })

  it('keeps an outer no_principal on org_deactivated', async () => {
    forced = { kind: 'no_principal' }
    const result = await run(mockReq())
    expect(result.res.statusCode).toBe(401)
    expect(result.nexted).toBe(false)
    expect(audits.at(-1)?.details).toMatchObject({ reason: 'org_deactivated' })
  })

  it('builds a composed principal that is not the outer principal and has no copied org tree', async () => {
    const outer = {
      orgId: 3,
      homeFinancialTree: { orgIds: [3] },
      effectiveOrgAdmission: { targetOrgId: 3 },
    }
    const first = composedOrgProfile(null)
    Object.assign(first, { principal: outer })
    const opened = await run(first, 'read')
    expect(opened.nexted).toBe(true)
    expect(first.principal).not.toBe(outer)
    expect(first.principal?.homeFinancialTree).toBeUndefined()
    expect(first.principal?.effectiveOrgAdmission).toBeUndefined()
    const second = composedOrgProfile(null)
    await run(second, 'read')
    expect(second.principal).not.toBe(first.principal)
  })
})

describe('AssistantBearerAuthenticator per-IP limit', () => {
  const verify = vi.fn(async () => {
    throw new Error('should not verify')
  })

  beforeEach(() => {
    vi.stubEnv('QUIVER_INTEGRATION_DB', '')
    verify.mockClear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function authenticator(mcpIpPerMinute?: () => Promise<number | 'invalid'>) {
    return new AssistantBearerAuthenticator({
      dataSource: { getRepository: () => ({ findOne: async () => null }) } as never,
      verifier: { verify } as never,
      grants: {} as never,
      oauthClientId: CLIENT,
      flagOn: async () => true,
      ...(mcpIpPerMinute != null ? { mcpIpPerMinute } : {}),
      limiter: new MemoryAssistantLimiter(),
      resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource',
      audit: async () => undefined,
    })
  }

  /** Status codes for `count` tokenless calls from one IP. 401 means the IP limit let it through. */
  async function statuses(
    auth: AssistantBearerAuthenticator,
    count: number,
    surface: 'read' | 'mcp' = 'mcp',
  ): Promise<number[]> {
    const out: number[] = []
    for (let i = 0; i < count; i += 1) {
      const res = mockRes()
      const next = vi.fn()
      await auth.authenticate(
        mockReq({ headers: {}, ip: '198.51.100.20' }),
        res as unknown as Response,
        next,
        { surface },
      )
      expect(next).not.toHaveBeenCalled()
      out.push(res.statusCode)
    }
    return out
  }

  it('refuses call 301 from one IP at the default of 300 and runs nothing for it', async () => {
    const codes = await statuses(authenticator(), 301)
    expect(codes.slice(0, 300).every((code) => code === 401)).toBe(true)
    expect(codes[300]).toBe(429)
    expect(verify).not.toHaveBeenCalled()
  })

  it('uses the setting: 300 limits at 301, 0 never limits, 301 clamps to 300', async () => {
    const at300 = await statuses(
      authenticator(async () => 300),
      301,
    )
    expect(at300.lastIndexOf(401)).toBe(299)
    expect(at300[300]).toBe(429)

    const unlimited = await statuses(
      authenticator(async () => 0),
      350,
    )
    expect(unlimited.every((code) => code === 401)).toBe(true)

    const clamped = await statuses(
      authenticator(async () => 301),
      301,
    )
    expect(clamped.lastIndexOf(401)).toBe(299)
    expect(clamped[300]).toBe(429)
  })

  it('refuses the first call when the setting is invalid or cannot be read', async () => {
    for (const read of [
      async () => -1,
      async () => 1.5,
      async () => 'invalid' as const,
      async () => {
        throw new Error('settings down')
      },
    ]) {
      expect(await statuses(authenticator(read), 1)).toEqual([429])
    }
    expect(verify).not.toHaveBeenCalled()
  })

  it('keeps the direct Bearer read limit at 120 whatever the MCP setting says', async () => {
    const codes = await statuses(
      authenticator(async () => 0),
      121,
      'read',
    )
    expect(codes.lastIndexOf(401)).toBe(119)
    expect(codes[120]).toBe(429)
  })
})
