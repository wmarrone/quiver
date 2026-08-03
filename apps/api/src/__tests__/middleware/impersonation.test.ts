import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AuditLog } from '../../entities/AuditLog'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import { User } from '../../entities/User'
import type * as UserOrgMembershipServiceModule from '../../services/users/UserOrgMembershipService'

vi.mock('../../services/users/UserOrgMembershipService', async (importOriginal) => {
  const actual = await importOriginal<typeof UserOrgMembershipServiceModule>()
  return {
    ...actual,
    resolveHomeOrgForUser: async (_ds: unknown, user: User, activeOrgId: number | undefined) => {
      const o = user.org
      if (o == null || o.deactivatedAt != null) {
        return null
      }
      if (activeOrgId != null && activeOrgId === 999) {
        return {
          orgId: 999,
          orgSlug: 'other',
          orgType: 2,
          isAdmin: false,
          isProvider: true,
        }
      }
      return {
        orgId: o.id,
        orgSlug: o.slug,
        orgType: o.type,
        isAdmin: user.isAdmin,
        isProvider: user.isProvider,
      }
    },
  }
})

type SessionLike = {
  actingAsUserId?: number
  activeOrgId?: number
  save: (cb: (err?: Error) => void) => void
}

function makeReq(principal: Principal | undefined, session: SessionLike): Request {
  return {
    principal,
    session,
    audit: undefined,
    headers: { 'user-agent': 'vitest' },
    method: 'GET',
    originalUrl: '/api/test',
    ip: '127.0.0.1',
  } as unknown as Request
}

function makeRes(): Response {
  return {} as unknown as Response
}

function makeUserOrg(opts: {
  id: number
  orgId: number
  orgType: number
  orgSlug: string
  isAdmin?: boolean
  isProvider?: boolean
  email?: string
  deactivated?: boolean
  orgDeactivated?: boolean
}): User {
  const u = new User()
  u.id = opts.id
  u.slug = `u-${opts.id}`
  u.email = opts.email ?? `u-${opts.id}@ex.com`
  u.firstName = 'A'
  u.lastName = 'B'
  u.orgId = opts.orgId
  u.isAdmin = opts.isAdmin ?? false
  u.isProvider = opts.isProvider ?? false
  u.cognitoSub = null
  u.deactivatedAt = opts.deactivated ? new Date() : null
  u.lastLoginAt = null
  u.createdAt = new Date()
  u.updatedAt = new Date()
  u.org = {
    id: opts.orgId,
    slug: opts.orgSlug,
    type: opts.orgType,
    deactivatedAt: opts.orgDeactivated ? new Date() : null,
  } as User['org']
  return u
}

function makeDataSource(opts: { findUser: (id: number) => User | null }): {
  ds: DataSource
  auditRows: object[]
} {
  const auditRows: object[] = []
  const ds = {
    getRepository: (e: object) => {
      if (e === User) {
        return {
          findOne: async ({ where }: { where: { id: number } }) => opts.findUser(where.id),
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

function operatorPrincipal(over: Partial<Principal> = {}): Principal {
  return testPrincipal({
    userId: 1,
    orgId: 100,
    orgSlug: 'platform',
    isAdmin: true,
    isProvider: false,
    orgType: PLATFORM_ORG_TYPE_CODE,
    effectiveOrgId: 100,
    effectiveOrgSlug: 'platform',
    effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    ...over,
  })
}

function withSession(actingAsUserId?: number, activeOrgId?: number): SessionLike {
  const session: SessionLike = { save: (cb) => cb() }
  if (actingAsUserId != null) {
    session.actingAsUserId = actingAsUserId
  }
  if (activeOrgId != null) {
    session.activeOrgId = activeOrgId
  }
  return session
}

describe('createImpersonationMiddleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('no session.actingAsUserId: clears actingAsUserId and continues', async () => {
    const { ds } = makeDataSource({ findUser: () => null })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal({ actingAsUserId: 999 })
    const session = withSession()
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(p.actingAsUserId).toBeNull()
    expect(next).toHaveBeenCalledTimes(1)
    expect(next).toHaveBeenCalledWith()
  })

  it('not an operator with actingAs: clears session + audits IMPERSONATION_TERMINATED(not_operator)', async () => {
    const { ds, auditRows } = makeDataSource({ findUser: () => null })
    const mw = createImpersonationMiddleware(ds)
    const p = testPrincipal({
      userId: 5,
      orgId: 50,
      orgType: 2,
      effectiveOrgType: 2,
      effectiveOrgId: 50,
      homeOrgType: 2,
      homeIsAdmin: false,
    })
    const session = withSession(7)
    const req = makeReq(p, session)
    const saveSpy = vi.spyOn(session, 'save')
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(saveSpy).toHaveBeenCalled()
    expect(session.actingAsUserId).toBeUndefined()
    expect(auditRows).toHaveLength(1)
    const row = auditRows[0] as { action: string; details: { reason: string } }
    expect(row.action).toBe('IMPERSONATION_TERMINATED')
    expect(row.details.reason).toBe('not_operator')
  })

  it('target missing: clears session + audits target_missing', async () => {
    const { ds, auditRows } = makeDataSource({ findUser: () => null })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(session.actingAsUserId).toBeUndefined()
    expect((auditRows[0] as { details: { reason: string } }).details.reason).toBe('target_missing')
  })

  it('target deactivated: audits target_deactivated and clears', async () => {
    const target = makeUserOrg({
      id: 42,
      orgId: 200,
      orgType: 2,
      orgSlug: 'acme',
      deactivated: true,
    })
    const { ds, auditRows } = makeDataSource({ findUser: () => target })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(session.actingAsUserId).toBeUndefined()
    expect((auditRows[0] as { details: { reason: string } }).details.reason).toBe(
      'target_deactivated',
    )
  })

  it('target org deactivated: audits target_org_deactivated', async () => {
    const target = makeUserOrg({
      id: 42,
      orgId: 200,
      orgType: 2,
      orgSlug: 'acme',
      orgDeactivated: true,
    })
    const { ds, auditRows } = makeDataSource({ findUser: () => target })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect((auditRows[0] as { details: { reason: string } }).details.reason).toBe(
      'target_org_deactivated',
    )
    expect(session.actingAsUserId).toBeUndefined()
    expect(next).toHaveBeenCalledWith()
  })

  it('target is also a platform operator: refuses (target_is_operator)', async () => {
    const target = makeUserOrg({
      id: 42,
      orgId: 100,
      orgType: PLATFORM_ORG_TYPE_CODE,
      orgSlug: 'platform',
      isAdmin: true,
    })
    const { ds, auditRows } = makeDataSource({ findUser: () => target })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect((auditRows[0] as { details: { reason: string } }).details.reason).toBe(
      'target_is_operator',
    )
    expect(session.actingAsUserId).toBeUndefined()
    expect(next).toHaveBeenCalledWith()
  })

  it('happy path: rebuilds principal from target, keeps home*', async () => {
    const target = makeUserOrg({
      id: 42,
      orgId: 200,
      orgType: 2,
      orgSlug: 'acme',
      isAdmin: true,
      isProvider: false,
    })
    const { ds } = makeDataSource({ findUser: () => target })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(p.userId).toBe(42)
    expect(p.orgId).toBe(200)
    expect(p.orgSlug).toBe('acme')
    expect(p.isAdmin).toBe(true)
    expect(p.orgType).toBe(2)
    expect(p.effectiveOrgId).toBe(200)
    expect(p.effectiveOrgType).toBe(2)
    expect(p.actingAsUserId).toBe(42)
    expect(p.roleKeys).toEqual(['practice_manager'])
    expect(p.homeUserId).toBe(1)
    expect(p.homeOrgType).toBe(PLATFORM_ORG_TYPE_CODE)
    expect(p.homeIsAdmin).toBe(true)
    expect(session.actingAsUserId).toBe(42)
  })

  it('honors session.activeOrgId membership for the target', async () => {
    const target = makeUserOrg({
      id: 42,
      orgId: 200,
      orgType: 2,
      orgSlug: 'acme',
      isAdmin: true,
      isProvider: false,
    })
    const { ds } = makeDataSource({ findUser: () => target })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42, 999)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(p.userId).toBe(42)
    expect(p.orgId).toBe(999)
    expect(p.orgSlug).toBe('other')
    expect(p.isAdmin).toBe(false)
    expect(p.isProvider).toBe(true)
    expect(p.effectiveOrgId).toBe(999)
    expect(p.actingAsUserId).toBe(42)
    expect(p.homeOrgType).toBe(PLATFORM_ORG_TYPE_CODE)
  })

  it('async failure: forwards error to next(err)', async () => {
    const ds = {
      getRepository: () => ({
        findOne: async () => {
          throw new Error('boom')
        },
      }),
    } as unknown as DataSource
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledTimes(1)
    const err = next.mock.calls[0]![0] as Error
    expect(err.message).toBe('boom')
  })
})
