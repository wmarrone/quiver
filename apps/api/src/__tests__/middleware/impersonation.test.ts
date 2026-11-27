import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AuditLog } from '../../entities/AuditLog'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { User } from '../../entities/User'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type * as UserOrgMembershipServiceModule from '../../services/users/UserOrgMembershipService'

vi.mock('../../services/users/UserOrgMembershipService', async (importOriginal) => {
  const actual = await importOriginal<typeof UserOrgMembershipServiceModule>()
  return {
    ...actual,
    resolveHomeOrgForUser: async (_ds: unknown, user: User, activeOrgId: number | undefined) => {
      const o = user.org
      if (o == null || o.deactivatedAt != null) {
        return { kind: 'no_principal' as const }
      }
      if (activeOrgId != null && activeOrgId === 999) {
        return {
          kind: 'ok' as const,
          home: {
            orgId: 999,
            orgSlug: 'other',
            orgType: 2,
            isPracticeGroup: false,
            isAdmin: false,
            isProvider: true,
          },
        }
      }
      return {
        kind: 'ok' as const,
        home: {
          orgId: o.id,
          orgSlug: o.slug,
          orgType: o.type,
          isPracticeGroup: o.isPracticeGroup === true,
          isAdmin: user.isAdmin,
          isProvider: user.isProvider,
        },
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
  isPracticeGroup?: boolean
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
    isPracticeGroup: opts.isPracticeGroup === true,
    deactivatedAt: opts.orgDeactivated ? new Date() : null,
  } as User['org']
  return u
}

function makeDataSource(opts: {
  findUser: (id: number) => User | null
  membership?: { userId: number; orgId: number; nonclinicalScope: number }
  grants?: { userId: number; orgId: number; operatingUnitId: number }[]
  units?: { id: number; orgId: number; slug: string; deactivatedAt: Date | null }[]
  locations?: {
    id: number
    orgId: number
    operatingUnitId: number | null
    deactivatedAt: Date | null
  }[]
}): {
  ds: DataSource
  auditRows: object[]
} {
  const auditRows: object[] = []
  const grants = opts.grants ?? []
  const units = opts.units ?? []
  const locations = opts.locations ?? []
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
      if (e === UserOrgMembership) {
        return {
          findOne: async ({ where }: { where: { userId: number; orgId: number } }) => {
            if (
              opts.membership != null &&
              opts.membership.userId === where.userId &&
              opts.membership.orgId === where.orgId
            ) {
              return opts.membership
            }
            return null
          },
        }
      }
      if (e === UserOperatingUnitGrant) {
        return {
          find: async ({ where }: { where: { userId: number; orgId: number } }) =>
            grants.filter((g) => g.userId === where.userId && g.orgId === where.orgId),
        }
      }
      if (e === OperatingUnit) {
        return {
          findOne: async ({ where }: { where: { id: number } }) =>
            units.find((u) => u.id === where.id && u.deactivatedAt == null) ?? null,
          find: async ({ where }: { where: { id: unknown; orgId?: number } }) => {
            const ids =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : []
            return units.filter(
              (u) =>
                ids.includes(u.id) &&
                (where.orgId == null || u.orgId === where.orgId) &&
                u.deactivatedAt == null,
            )
          },
        }
      }
      if (e === Location) {
        return {
          find: async ({
            where,
          }: {
            where: { orgId?: number; operatingUnitId?: unknown; id?: unknown }
          }) => {
            const ouIds =
              where.operatingUnitId != null &&
              typeof where.operatingUnitId === 'object' &&
              'value' in where.operatingUnitId &&
              Array.isArray((where.operatingUnitId as { value: unknown }).value)
                ? (where.operatingUnitId as { value: number[] }).value
                : typeof where.operatingUnitId === 'number'
                  ? [where.operatingUnitId]
                  : null
            const locIds =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : typeof where.id === 'number'
                  ? [where.id]
                  : null
            return locations.filter((l) => {
              if (where.orgId != null && l.orgId !== where.orgId) return false
              if (l.deactivatedAt != null) return false
              if (ouIds != null) {
                return l.operatingUnitId != null && ouIds.includes(l.operatingUnitId)
              }
              if (locIds != null) {
                return locIds.includes(l.id)
              }
              return true
            })
          },
        }
      }
      return {
        findOne: async () => null,
        find: async () => [],
        extend: () => ({}),
      }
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
    expect(p.nonclinicalScope).toEqual({ kind: 'none' })
  })

  it('act-as a unit manager inherits the target restriction', async () => {
    const target = makeUserOrg({
      id: 42,
      orgId: 200,
      orgType: 2,
      orgSlug: 'acme',
      isAdmin: true,
      isProvider: false,
    })
    const { ds } = makeDataSource({
      findUser: () => target,
      membership: { userId: 42, orgId: 200, nonclinicalScope: 2 },
      grants: [{ userId: 42, orgId: 200, operatingUnitId: 7 }],
      units: [{ id: 7, orgId: 200, slug: 'waterloo', deactivatedAt: null }],
      locations: [{ id: 101, orgId: 200, operatingUnitId: 7, deactivatedAt: null }],
    })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    expect(p.nonclinicalScope).toEqual({ kind: 'unrestricted' })
    const session = withSession(42)
    const req = makeReq(p, session)
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(p.nonclinicalScope).toEqual({
      kind: 'units',
      operatingUnitIds: [7],
      operatingUnitSlugs: ['waterloo'],
      locationIds: [101],
    })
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

  it('QVR-261-AC10: derives practice_pcc / practice_provider / practice_manager when impersonating a practice-group user', async () => {
    const pccTarget = makeUserOrg({
      id: 71,
      orgId: 300,
      orgType: 1,
      orgSlug: 'pg-target',
      isPracticeGroup: true,
      isAdmin: false,
      isProvider: false,
    })
    const { ds } = makeDataSource({ findUser: () => pccTarget })
    const mw = createImpersonationMiddleware(ds)
    const p = operatorPrincipal()
    const req = makeReq(p, withSession(71))
    const next = vi.fn()
    await mw(req, makeRes(), next)
    expect(next).toHaveBeenCalledWith()
    expect(p.roleKeys).toEqual(['practice_pcc'])
    expect(p.orgType).toBe(1)
    expect(p.actingAsUserId).toBe(71)

    const netTarget = makeUserOrg({
      id: 72,
      orgId: 301,
      orgType: 1,
      orgSlug: 'net-target',
      isPracticeGroup: false,
      isAdmin: false,
      isProvider: false,
    })
    const { ds: dsNet } = makeDataSource({ findUser: () => netTarget })
    const pNet = operatorPrincipal()
    const nextNet = vi.fn()
    await createImpersonationMiddleware(dsNet)(makeReq(pNet, withSession(72)), makeRes(), nextNet)
    expect(nextNet).toHaveBeenCalledWith()
    expect(pNet.roleKeys).toEqual(['org_user'])
  })
})
