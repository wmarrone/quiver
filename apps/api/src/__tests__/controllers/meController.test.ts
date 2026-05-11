import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { User } from '../../entities/User'
import { createMeController } from '../../controllers/meController'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const mockGetAccess = vi.fn()

vi.mock('../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    getAccess: (...args: unknown[]) => mockGetAccess(...args),
    isFeatureEnabled: vi.fn(),
  })),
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
      return { extend: () => ({}) }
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
    mockGetAccess.mockResolvedValue({
      features: ['org-admin.users.manage'],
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
    })
  })

  it('401 when principal missing', async () => {
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    await c.featureAccess({ principal: undefined } as unknown as Request, res, vi.fn())
    expect(bag.status).toBe(401)
  })
})
