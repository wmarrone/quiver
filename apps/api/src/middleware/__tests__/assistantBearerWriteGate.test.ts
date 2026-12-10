import type { NextFunction, Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createComposedRequest } from '../../mcp/composeRequest'
import { AssistantBearerAuthenticator, type BearerAuditEvent } from '../assistantBearer'

vi.mock('../../services/users/UserOrgMembershipService', () => ({
  resolveHomeOrgForUser: vi.fn(async () => ({
    kind: 'ok' as const,
    home: {
      orgId: 3,
      orgSlug: 'practice',
      orgType: 1,
      isAdmin: false,
      isProvider: false,
    },
  })),
}))

vi.mock('../../services/authz/resolveNonclinicalScope', () => ({
  attachNonclinicalScope: vi.fn(async () => undefined),
}))

const CLIENT = 'assistant-client'
const READ = 'openid quiver/api.read'
const READ_WRITE = 'openid quiver/api.read quiver/api.write'

function mockRes() {
  return {
    headersSent: false,
    statusCode: 200,
    body: undefined as unknown,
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
    setHeader() {
      return this
    },
  }
}

describe('assistant write gate', () => {
  const audits: BearerAuditEvent[] = []
  let scope: string
  let scopeLevel: string | undefined
  let writeOn: (() => Promise<boolean>) | undefined
  let findForUser: () => Promise<unknown>
  let audit: (req: Request, event: BearerAuditEvent) => Promise<void>
  let verify: ReturnType<typeof vi.fn>

  beforeEach(() => {
    audits.length = 0
    scope = READ_WRITE
    scopeLevel = 'read_write'
    writeOn = async () => true
    findForUser = async () => ({
      id: 11,
      slug: 'grant1',
      status: 'active',
      cognitoOriginJti: 'origin-1',
      connectedAt: new Date(0),
      ...(scopeLevel != null ? { scopeLevel } : {}),
    })
    audit = async (_req, event) => {
      audits.push(event)
    }
    verify = vi.fn(async () => ({
      sub: 'sub-1',
      clientId: CLIENT,
      originJti: 'origin-1',
      iat: 1,
      username: 'ada',
      scope,
    }))
  })

  function authenticator() {
    return new AssistantBearerAuthenticator({
      dataSource: {
        getRepository: () => ({
          findOne: async () => ({ id: 7, orgId: 3, cognitoSub: 'sub-1', deactivatedAt: null }),
        }),
      } as never,
      verifier: { verify } as never,
      grants: { findForUser: () => findForUser() } as never,
      oauthClientId: CLIENT,
      flagOn: async () => true,
      ...(writeOn != null ? { writeOn } : {}),
      limiter: { allow: async () => true },
      resourceMetadataUrl: 'https://api.example/.well-known/oauth-protected-resource',
      audit: (req, event) => audit(req, event),
    })
  }

  function composed(method: string, path: string, withAudit = true, confirmed = false): Request {
    const call = createComposedRequest({
      url: `/api${path}`,
      authorization: 'Bearer good',
      remoteAddress: '203.0.113.50',
      ...(confirmed ? { confirmed: { stateFingerprint: 'fp-test', payloadHash: 'ph-test' } } : {}),
    })
    const req = call.req as unknown as Request
    Object.assign(req, { method, baseUrl: '/api', path })
    if (withAudit) Object.assign(req, { audit: { log: async () => undefined } })
    return req
  }

  function direct(method: string, path: string): Request {
    return {
      method,
      baseUrl: '/api',
      path,
      headers: { authorization: 'Bearer good' },
      ip: '203.0.113.10',
    } as unknown as Request
  }

  async function run(req: Request, surface: 'read' | 'mcp' = 'read') {
    const res = mockRes()
    let nexted = false
    const next: NextFunction = () => {
      nexted = true
    }
    await authenticator().authenticate(req, res as unknown as Response, next, { surface })
    return { res, nexted }
  }

  function refusals() {
    return audits.filter((row) => row.action === 'AUTHZ_FORBIDDEN')
  }

  async function expectRefused(req: Request, gate: string) {
    audits.length = 0
    const { res, nexted } = await run(req)
    expect(nexted).toBe(false)
    expect(res.statusCode).toBe(403)
    expect(res.body).toMatchObject({ type: '/problems/forbidden', status: 403 })
    expect(refusals()).toHaveLength(1)
    expect(refusals()[0]!.details).toEqual({
      via: 'assistant_bearer',
      reason: 'write_not_permitted',
      gate,
    })
    expect(req.principal).toBeUndefined()
  }

  it('lets a composed POST and PATCH through when every gate holds', async () => {
    for (const req of [
      composed('POST', '/location-tags'),
      composed('POST', '/documents'),
      composed('POST', '/documents/abc123/confirm'),
      composed('PATCH', '/location-tags/abc123'),
      composed('DELETE', '/location-tags/abc123', true, true),
      composed('PUT', '/operating-units/abc123/members'),
      composed('PATCH', '/org-profile'),
    ]) {
      const { nexted } = await run(req)
      expect(nexted).toBe(true)
      expect(req.principal?.authn).toMatchObject({ method: 'assistant_bearer', via: 'mcp' })
    }
    expect(refusals()).toEqual([])
  })

  it('QVR-171 R12 refuses unconfirmed confirm-tier writes with confirm_required', async () => {
    await expectRefused(
      composed('DELETE', '/location-tags/abc123', true, false),
      'confirm_required',
    )
  })

  it('QVR-167-AC8 refuses document create and confirm for a read grant and when writes are off', async () => {
    scope = READ
    scopeLevel = 'read'
    await expectRefused(composed('POST', '/documents'), 'token')
    await expectRefused(composed('POST', '/documents/abc123/confirm'), 'token')
    scope = READ_WRITE
    scopeLevel = 'read_write'
    writeOn = async () => false
    await expectRefused(composed('POST', '/documents'), 'setting')
    await expectRefused(composed('POST', '/documents/abc123/confirm'), 'setting')
  })

  it('QVR-167-AC8 admits a composed download link for a read grant and refuses content', async () => {
    scope = READ
    scopeLevel = 'read'
    writeOn = async () => false
    const allowed = await run(composed('GET', '/documents/abc123/download-url'))
    expect(allowed.nexted).toBe(true)
    const content = await run(composed('GET', '/documents/abc123/content'))
    expect(content.nexted).toBe(false)
    expect(content.res.statusCode).toBe(401)
  })

  it('returns 401 before verification for a direct write or a never-agent route', async () => {
    for (const req of [
      direct('POST', '/location-tags'),
      direct('PATCH', '/location-tags/abc123'),
      direct('DELETE', '/location-tags/abc123'),
      direct('POST', '/me/assistant-grant/scope'),
      direct('POST', '/users'),
      direct('POST', '/me/impersonate'),
    ]) {
      const { res, nexted } = await run(req)
      expect(nexted).toBe(false)
      expect(res.statusCode).toBe(401)
    }
    expect(verify).not.toHaveBeenCalled()
    expect(audits).toEqual([])
  })

  it('refuses at the allowlist gate for PUT, DELETE, an unlisted route and a never-agent route', async () => {
    await expectRefused(composed('PUT', '/location-tags/abc123'), 'allowlist')
    await expectRefused(composed('POST', '/reports'), 'allowlist')
    await expectRefused(composed('PUT', '/operating-units/abc123'), 'allowlist')
    await expectRefused(composed('PUT', '/operating-units/abc123/members/extra'), 'allowlist')
    await expectRefused(composed('POST', '/me/assistant-grant/scope'), 'allowlist')
    await expectRefused(composed('PATCH', '/location-tags/abc123/extra'), 'allowlist')
  })

  it('refuses at the setting gate when off, absent or unreadable', async () => {
    writeOn = async () => false
    await expectRefused(composed('POST', '/location-tags'), 'setting')
    writeOn = undefined
    await expectRefused(composed('POST', '/location-tags'), 'setting')
    writeOn = async () => {
      throw new Error('settings down')
    }
    await expectRefused(composed('POST', '/location-tags'), 'setting')
  })

  it('refuses at the token gate for a read-only token', async () => {
    scope = READ
    await expectRefused(composed('POST', '/location-tags'), 'token')
  })

  it('refuses at the grant gate for a read grant, a grant with no level, and a failed lookup', async () => {
    scopeLevel = 'read'
    await expectRefused(composed('POST', '/location-tags'), 'grant')
    scopeLevel = undefined
    await expectRefused(composed('PATCH', '/location-tags/abc123'), 'grant')
    findForUser = async () => {
      throw new Error('db down')
    }
    await expectRefused(composed('POST', '/location-tags'), 'grant')
  })

  it('names the first gate that misses, including when the grant lookup failed', async () => {
    writeOn = async () => false
    scope = READ
    await expectRefused(composed('PUT', '/location-tags/abc123'), 'allowlist')
    findForUser = async () => {
      throw new Error('db down')
    }
    await expectRefused(composed('POST', '/location-tags'), 'setting')
  })

  it('refuses at the audit gate when the request has no audit writer', async () => {
    await expectRefused(composed('POST', '/location-tags', false), 'audit')
  })

  it('still refuses when the refusal row cannot be written', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    audit = async () => {
      throw new Error('audit down')
    }
    scope = READ
    const { res, nexted } = await run(composed('POST', '/location-tags'))
    expect(nexted).toBe(false)
    expect(res.statusCode).toBe(403)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"gate":"token"'))
    error.mockRestore()
  })

  it('keeps reads working for a read grant and rethrows a failed lookup on a read', async () => {
    scopeLevel = 'read'
    scope = READ
    const read = await run(composed('GET', '/location-tags'))
    expect(read.nexted).toBe(true)
    findForUser = async () => {
      throw new Error('db down')
    }
    await expect(run(composed('GET', '/location-tags'))).rejects.toThrow('db down')
  })

  it('computes writeAllowed on POST /mcp only', async () => {
    const mcp = direct('POST', '/')
    Object.assign(mcp, { baseUrl: '/mcp' })
    await run(mcp, 'mcp')
    expect(mcp.principal?.authn).toMatchObject({ writeAllowed: true })
    const read = composed('GET', '/location-tags')
    await run(read)
    expect(read.principal?.authn).not.toHaveProperty('writeAllowed')
    for (const change of [
      () => (scopeLevel = 'read'),
      () => (scope = READ),
      () =>
        (writeOn = async () => {
          throw new Error('settings down')
        }),
    ]) {
      scopeLevel = 'read_write'
      scope = READ_WRITE
      writeOn = async () => true
      change()
      const req = direct('POST', '/')
      Object.assign(req, { baseUrl: '/mcp' })
      const { nexted } = await run(req, 'mcp')
      expect(nexted).toBe(true)
      expect(req.principal?.authn).toMatchObject({ writeAllowed: false })
    }
  })

  it('blocks /api/external-credentials for every method including QVR-201 linkedContractSlug and credentialType queries (AC7)', async () => {
    for (const [method, path] of [
      ['GET', '/external-credentials'],
      ['GET', '/external-credentials?linkedContractSlug=c123456789012345678901'],
      ['GET', '/external-credentials?credentialType=utility_account'],
    ] as const) {
      const cleanPath = path.split('?')[0]!
      const { res, nexted } = await run(composed(method, cleanPath))
      expect(nexted, `${method} ${path}`).toBe(false)
      expect(res.statusCode, `${method} ${path}`).toBe(401)
    }
    expect(verify).not.toHaveBeenCalled()
    await expectRefused(composed('POST', '/external-credentials'), 'allowlist')
    await expectRefused(
      composed('PATCH', '/external-credentials/cred123456789012345678'),
      'allowlist',
    )
  })
})
