import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { createImpersonationController } from '../../controllers/impersonationController'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

type Session = {
  actingAsUserId?: number
  activeOrgId?: number
  save: (cb: (err?: Error) => void) => void
}

function makeReq(principal: Principal | undefined, session: Session, extras: object = {}): Request {
  return {
    principal,
    session,
    headers: { 'user-agent': 'vitest' },
    method: 'GET',
    originalUrl: '/api/me/impersonate',
    ip: '127.0.0.1',
    ...extras,
  } as unknown as Request
}

function makeRes(): {
  res: Response
  out: { code?: number; body?: unknown; ended?: boolean }
} {
  const out: { code?: number; body?: unknown; ended?: boolean } = {}
  const res = {
    status(c: number) {
      out.code = c
      return this
    },
    type() {
      return this
    },
    json(b: unknown) {
      out.body = b
      return this
    },
    end() {
      out.ended = true
      return this
    },
  } as unknown as Response
  return { res, out }
}

function operatorPrincipal(): Principal {
  return testPrincipal({
    userId: 1,
    orgId: 100,
    orgSlug: 'platform',
    isAdmin: true,
    orgType: PLATFORM_ORG_TYPE_CODE,
    effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
  })
}

function makeUser(id: number, orgId: number, orgType: number, isAdmin = false): User {
  const u = new User()
  u.id = id
  u.slug = `u-${id}`
  u.email = `u-${id}@ex.com`
  u.firstName = 'A'
  u.lastName = 'B'
  u.orgId = orgId
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  u.createdAt = new Date()
  u.updatedAt = new Date()
  u.org = { id: orgId, slug: `o-${orgId}`, type: orgType, deactivatedAt: null } as User['org']
  return u
}

function makeDs(opts: {
  user?: User | null
  org?: { id: number; slug: string; type: number } | null
}): { ds: DataSource; auditRows: object[] } {
  const auditRows: object[] = []
  const ds = {
    getRepository: (e: object) => {
      if (e === User) {
        return {
          findOne: async () => opts.user ?? null,
          createQueryBuilder: () => {
            const filters: Record<string, unknown> = {}
            const api = {
              where: (_s: string, p: Record<string, unknown>) => {
                Object.assign(filters, p)
                return api
              },
              andWhere: (_s: string, p?: Record<string, unknown>) => {
                if (p) Object.assign(filters, p)
                return api
              },
              orderBy: () => api,
              take: () => api,
              getMany: async () => (opts.user != null ? [opts.user] : []),
            }
            return api
          },
        }
      }
      if (e === Org) {
        const o = opts.org ?? null
        return {
          findOne: async () => o,
        }
      }
      if (e === AuditLog) {
        return {
          extend: () => ({
            insert: async (row: object) => {
              auditRows.push(row)
            },
            ...appendOnlyAuditLogGuards,
          }),
        }
      }
      return { extend: () => ({}) }
    },
  } as unknown as DataSource
  return { ds, auditRows }
}

describe('impersonationController.start', () => {
  it('403 when caller is not an operator', async () => {
    const { ds } = makeDs({})
    const c = createImpersonationController(ds)
    const p = testPrincipal({ userId: 9, orgId: 9, orgType: 2 })
    const session: Session = { save: (cb) => cb() }
    const { res, out } = makeRes()
    await c.start(makeReq(p, session, { body: { userId: 1 } }), res, vi.fn())
    expect(out.code).toBe(403)
  })

  it('404 when target user missing', async () => {
    const { ds } = makeDs({ user: null })
    const c = createImpersonationController(ds)
    const session: Session = { save: (cb) => cb() }
    const { res, out } = makeRes()
    await c.start(makeReq(operatorPrincipal(), session, { body: { userId: 7 } }), res, vi.fn())
    expect(out.code).toBe(404)
    expect(session.actingAsUserId).toBeUndefined()
  })

  it('403 when target is a platform operator', async () => {
    const target = makeUser(7, 100, PLATFORM_ORG_TYPE_CODE, true)
    const { ds } = makeDs({ user: target })
    const c = createImpersonationController(ds)
    const session: Session = { save: (cb) => cb() }
    const { res, out } = makeRes()
    await c.start(makeReq(operatorPrincipal(), session, { body: { userId: 7 } }), res, vi.fn())
    expect(out.code).toBe(403)
    expect(session.actingAsUserId).toBeUndefined()
  })

  it('happy path: 204 + saves session + writes IMPERSONATION_STARTED with acting_as_user_id', async () => {
    const target = makeUser(42, 200, 2, false)
    const { ds, auditRows } = makeDs({ user: target })
    const c = createImpersonationController(ds)
    const session: Session = { activeOrgId: 999, save: (cb) => cb() }
    const { res, out } = makeRes()
    await c.start(makeReq(operatorPrincipal(), session, { body: { userId: 42 } }), res, vi.fn())
    expect(out.code).toBe(204)
    expect(session.actingAsUserId).toBe(42)
    expect(session.activeOrgId).toBeUndefined()
    expect(auditRows).toHaveLength(1)
    const row = auditRows[0] as { action: string; actingAsUserId: number; resourceId: number }
    expect(row.action).toBe('IMPERSONATION_STARTED')
    expect(row.actingAsUserId).toBe(42)
    expect(row.resourceId).toBe(42)
  })
})

describe('impersonationController.stop', () => {
  it('403 when caller is not platform home admin', async () => {
    const { ds } = makeDs({})
    const c = createImpersonationController(ds)
    const p = testPrincipal({ userId: 9, orgId: 9, orgType: 2 })
    const session: Session = { actingAsUserId: 1, save: (cb) => cb() }
    const { res, out } = makeRes()
    await c.stop(makeReq(p, session), res, vi.fn())
    expect(out.code).toBe(403)
  })

  it('204 + audits when stopping while impersonating', async () => {
    const { ds, auditRows } = makeDs({})
    const c = createImpersonationController(ds)
    const session: Session = { actingAsUserId: 11, save: (cb) => cb() }
    // While impersonating: principal is the target user shape, but home* is the operator.
    const p = testPrincipal({
      userId: 11,
      orgId: 200,
      orgType: 2,
      effectiveOrgType: 2,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: 11,
    })
    const { res, out } = makeRes()
    await c.stop(makeReq(p, session), res, vi.fn())
    expect(out.code).toBe(204)
    expect(session.actingAsUserId).toBeUndefined()
    expect(auditRows).toHaveLength(1)
    const row = auditRows[0] as { action: string; actingAsUserId: number }
    expect(row.action).toBe('IMPERSONATION_STOPPED')
    expect(row.actingAsUserId).toBe(11)
  })

  it('204 with no audit when nothing to stop', async () => {
    const { ds, auditRows } = makeDs({})
    const c = createImpersonationController(ds)
    const session: Session = { save: (cb) => cb() }
    const { res, out } = makeRes()
    await c.stop(makeReq(operatorPrincipal(), session), res, vi.fn())
    expect(out.code).toBe(204)
    expect(auditRows).toHaveLength(0)
  })
})

describe('impersonationController.listCandidates', () => {
  it('403 when caller is not an operator', async () => {
    const { ds } = makeDs({})
    const c = createImpersonationController(ds)
    const p = testPrincipal({ userId: 9, orgId: 9, orgType: 2 })
    const session: Session = { save: (cb) => cb() }
    const req = makeReq(p, session, { query: { orgSlug: 'acme' } })
    const { res, out } = makeRes()
    await c.listCandidates(req, res, vi.fn())
    expect(out.code).toBe(403)
  })

  it('404 when target org missing', async () => {
    const { ds } = makeDs({ org: null })
    const c = createImpersonationController(ds)
    const session: Session = { save: (cb) => cb() }
    const req = makeReq(operatorPrincipal(), session, { query: { orgSlug: 'unknown' } })
    const { res, out } = makeRes()
    await c.listCandidates(req, res, vi.fn())
    expect(out.code).toBe(404)
  })

  it('returns users for org', async () => {
    const target = makeUser(42, 200, 2)
    const { ds } = makeDs({
      user: target,
      org: { id: 200, slug: 'acme', type: 2 },
    })
    const c = createImpersonationController(ds)
    const session: Session = { save: (cb) => cb() }
    const req = makeReq(operatorPrincipal(), session, { query: { orgSlug: 'acme', q: 'jane' } })
    const { res, out } = makeRes()
    await c.listCandidates(req, res, vi.fn())
    expect((out.body as { users: object[] }).users).toHaveLength(1)
  })
})
