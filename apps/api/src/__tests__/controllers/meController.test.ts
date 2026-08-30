import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { createMeController } from '../../controllers/meController'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type * as UserOrgMembershipServiceModule from '../../services/users/UserOrgMembershipService'

const mockResolveEffective = vi.fn()

const mockListActiveMembershipsForUser = vi.fn()
const mockUserHasActiveMembership = vi.fn()
const mockSetSessionActiveOrgId = vi.fn()

vi.mock('../../services/users/UserOrgMembershipService', async (importOriginal) => {
  const actual = await importOriginal<typeof UserOrgMembershipServiceModule>()
  return {
    ...actual,
    computeNeedsOrgSelection: vi.fn().mockResolvedValue(false),
    listActiveMembershipsForUser: (...args: unknown[]) => mockListActiveMembershipsForUser(...args),
    userHasActiveMembership: (...args: unknown[]) => mockUserHasActiveMembership(...args),
    setSessionActiveOrgId: (...args: unknown[]) => mockSetSessionActiveOrgId(...args),
    sessionActiveOrgId: () => undefined,
  }
})

const mockRecordAuditEvent = vi.fn().mockResolvedValue(undefined)
vi.mock('../../services/audit/recordAuditEvent', () => ({
  recordAuditEvent: (...args: unknown[]) => mockRecordAuditEvent(...args),
}))

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolveEffective(...args),
}))

function makeRes(): { res: Response; bag: { body?: unknown; status?: number } } {
  const bag: { body?: unknown; status?: number } = {}
  const res = {
    status(c: number) {
      bag.status = c
      return this
    },
    type() {
      return this
    },
    json(b: unknown) {
      bag.body = b
      return this
    },
    send(b?: unknown) {
      if (b !== undefined) {
        bag.body = b
      }
      return this
    },
  } as unknown as Response
  return { res, bag }
}

function makeUser(id: number, email: string): User {
  const u = new User()
  u.id = id
  u.slug = `u-${id}`
  u.email = email
  u.firstName = 'First'
  u.lastName = 'Last'
  u.orgId = 200
  u.isAdmin = false
  u.isProvider = false
  u.cognitoSub = `sub-${id}`
  u.deactivatedAt = null
  u.lastLoginAt = null
  u.createdAt = new Date()
  u.updatedAt = new Date()
  return u
}

function makeDs(users: Map<number, User>): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === User) {
        return {
          findOne: async ({ where }: { where: { id: number } }) => users.get(where.id) ?? null,
        }
      }
      // Org / OrgRelationship etc. used by resolveOpsScope; return empty scope.
      return { extend: () => ({}), findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

describe('createMeController.me', () => {
  it('returns { principal, impersonation: null } when not impersonating', async () => {
    const users = new Map<number, User>([[1, makeUser(1, 'a@b.com')]])
    const c = createMeController(makeDs(users))
    const { res, bag } = makeRes()
    const p: Principal = testPrincipal({
      userId: 1,
      orgId: 200,
      orgType: 2,
      orgSlug: 'home',
      isAdmin: true,
    })
    await c.me({ principal: p } as unknown as Request, res, vi.fn())
    const body = bag.body as {
      principal: { email: string; homeUserId: number }
      impersonation: unknown
    }
    expect(body.principal.email).toBe('a@b.com')
    expect(body.principal.homeUserId).toBe(1)
    expect(body.impersonation).toBeNull()
  })

  it('returns impersonation block when actingAsUserId is set', async () => {
    const actor = makeUser(1, 'operator@quiver.com')
    actor.isAdmin = true
    actor.orgId = 100
    const target = makeUser(42, 'target@acme.com')
    target.orgId = 200
    const users = new Map<number, User>([
      [1, actor],
      [42, target],
    ])
    const c = createMeController(makeDs(users))
    const { res, bag } = makeRes()
    const p: Principal = testPrincipal({
      userId: 42,
      orgId: 200,
      orgType: 2,
      orgSlug: 'acme',
      isAdmin: false,
      homeUserId: 1,
      homeOrgId: 100,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: 42,
    })
    await c.me({ principal: p } as unknown as Request, res, vi.fn())
    const body = bag.body as {
      principal: { email: string; homeUserId: number }
      impersonation: {
        actorUserId: number
        actorEmail: string
        actingAsUserId: number
        actingAsEmail: string
      } | null
    }
    expect(body.principal.email).toBe('target@acme.com')
    expect(body.impersonation).toEqual({
      actorUserId: 1,
      actorEmail: 'operator@quiver.com',
      actingAsUserId: 42,
      actingAsEmail: 'target@acme.com',
    })
  })

  it('401 when principal missing', async () => {
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.me({ principal: undefined } as unknown as Request, res, vi.fn())
    expect(bag.status).toBe(401)
  })
})

describe('createMeController.featureAccess', () => {
  it('returns features from resolver', async () => {
    mockResolveEffective.mockResolvedValue({
      features: ['org-admin.users.manage'],
      decisions: {
        'org-admin.users.manage': { granted: true, visible: true },
      },
    })
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'practice',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['practice_manager'],
      orgType: 2,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'practice',
      effectiveOrgType: 2,
      isCrossOrg: false,
      canAccessPhi: true,
    })
    const req = { principal: p } as unknown as Request
    await c.featureAccess(req, res, vi.fn())
    expect(bag.body).toEqual({
      features: ['org-admin.users.manage'],
      decisions: {
        'org-admin.users.manage': { granted: true, visible: true },
      },
    })
  })

  it('401 when principal missing', async () => {
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.featureAccess({ principal: undefined } as unknown as Request, res, vi.fn())
    expect(bag.status).toBe(401)
  })
})

function makeOrgsDs(orgs: Map<string, { id: number; slug: string }>): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === Org) {
        return {
          findOne: async ({ where }: { where: { slug: string } }) => orgs.get(where.slug) ?? null,
        }
      }
      return { findOne: async () => null }
    },
  } as unknown as DataSource
}

describe('createMeController.listOrgs', () => {
  beforeEach(() => {
    mockListActiveMembershipsForUser.mockReset()
    mockUserHasActiveMembership.mockReset()
    mockSetSessionActiveOrgId.mockReset()
    mockRecordAuditEvent.mockClear()
  })

  it('401 when principal missing', async () => {
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.listOrgs({ principal: undefined } as unknown as Request, res, vi.fn())
    expect(bag.status).toBe(401)
  })

  it('returns the caller’s active memberships', async () => {
    mockListActiveMembershipsForUser.mockResolvedValueOnce([
      {
        orgId: 200,
        orgSlug: 'alpha',
        orgName: 'Alpha',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        ehrSystem: 1,
        ehrPracticeId: '1333',
      },
    ])
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.listOrgs(
      { principal: testPrincipal({ userId: 7, orgId: 200 }) } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(bag.body).toEqual({
      orgs: [
        {
          orgId: 200,
          orgSlug: 'alpha',
          orgName: 'Alpha',
          orgType: 2,
          isAdmin: true,
          isProvider: false,
          ehrSystem: 1,
          ehrPracticeId: '1333',
        },
      ],
    })
    expect(mockListActiveMembershipsForUser).toHaveBeenCalledTimes(1)
  })
})

describe('createMeController.setActiveOrg', () => {
  beforeEach(() => {
    mockListActiveMembershipsForUser.mockReset()
    mockUserHasActiveMembership.mockReset()
    mockSetSessionActiveOrgId.mockReset()
    mockRecordAuditEvent.mockClear()
  })

  function makeReq(overrides: Partial<Record<string, unknown>>): Request {
    return {
      principal: testPrincipal({ userId: 7, orgId: 100, homeOrgId: 100 }),
      body: { orgSlug: 'beta' },
      session: {},
      ...overrides,
    } as unknown as Request
  }

  it('401 when principal missing', async () => {
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.setActiveOrg(
      { principal: undefined, body: {}, session: {} } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(bag.status).toBe(401)
  })

  it('204 when impersonating (membership on effective user)', async () => {
    const orgs = new Map([['beta', { id: 200, slug: 'beta' }]])
    mockUserHasActiveMembership.mockResolvedValueOnce(true)
    const c = createMeController(makeOrgsDs(orgs))
    const { res, bag } = makeRes()
    const req = makeReq({
      principal: testPrincipal({
        userId: 8,
        orgId: 100,
        orgSlug: 'alpha',
        actingAsUserId: 8,
        homeUserId: 7,
        homeOrgId: 1,
      }),
    })
    await c.setActiveOrg(req, res, vi.fn())
    expect(bag.status).toBe(204)
    expect(mockUserHasActiveMembership).toHaveBeenCalledWith(expect.anything(), 8, 200)
    expect(mockSetSessionActiveOrgId).toHaveBeenCalledWith(req, 200)
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1)
  })

  it('400 when body invalid', async () => {
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.setActiveOrg(makeReq({ body: {} }), res, vi.fn())
    expect(bag.status).toBe(400)
  })

  it('404 when org not found', async () => {
    const c = createMeController(makeOrgsDs(new Map()))
    const { res, bag } = makeRes()
    await c.setActiveOrg(makeReq({}), res, vi.fn())
    expect(bag.status).toBe(404)
  })

  it('403 when user has no active membership in target org', async () => {
    const orgs = new Map([['beta', { id: 200, slug: 'beta' }]])
    mockUserHasActiveMembership.mockResolvedValueOnce(false)
    const c = createMeController(makeOrgsDs(orgs))
    const { res, bag } = makeRes()
    await c.setActiveOrg(makeReq({}), res, vi.fn())
    expect(bag.status).toBe(403)
  })

  it('204 sets session.activeOrgId and audits ACTIVE_ORG_CHANGED', async () => {
    const orgs = new Map([['beta', { id: 200, slug: 'beta' }]])
    mockUserHasActiveMembership.mockResolvedValueOnce(true)
    const c = createMeController(makeOrgsDs(orgs))
    const { res, bag } = makeRes()
    const req = makeReq({})
    await c.setActiveOrg(req, res, vi.fn())
    expect(bag.status).toBe(204)
    expect(mockSetSessionActiveOrgId).toHaveBeenCalledWith(req, 200)
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1)
    const auditCall = mockRecordAuditEvent.mock.calls[0]![1] as {
      action: string
      resourceId: number
      details: {
        fromOrgId: number
        fromOrgSlug: string
        toOrgId: number
        toOrgSlug: string
      }
    }
    expect(auditCall.action).toBe('ACTIVE_ORG_CHANGED')
    expect(auditCall.resourceId).toBe(200)
    expect(auditCall.details.toOrgSlug).toBe('beta')
    expect(auditCall.details.fromOrgId).toBe(100)
  })
})
