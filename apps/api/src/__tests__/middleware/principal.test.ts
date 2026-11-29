import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPrincipalMiddleware } from '../../middleware/principal'
import { User } from '../../entities/User'
import { Org } from '../../entities/Org'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import { ORG_TYPE_BY_KEY, roleKeysForUser } from '@quiver/types'
import type * as UserOrgMembershipServiceModule from '../../services/users/UserOrgMembershipService'

const resolveState = vi.hoisted(() => ({ forbidLooseRebuild: false, looseRebuilds: 0 }))

vi.mock('../../services/users/UserOrgMembershipService', async (importOriginal) => {
  const actual = await importOriginal<typeof UserOrgMembershipServiceModule>()
  return {
    ...actual,
    resolveHomeOrgForUser: async (
      _ds: unknown,
      user: User,
      activeOrgId?: number,
      options?: { strict?: boolean },
    ) => {
      if (options?.strict !== true && activeOrgId == null) {
        resolveState.looseRebuilds += 1
        if (resolveState.forbidLooseRebuild) {
          throw new Error('revoked-hat audit must not rebuild a principal')
        }
      }
      const o = user.org
      if (o == null || o.deactivatedAt != null) {
        return { kind: 'no_principal' as const }
      }
      if (options?.strict === true && activeOrgId != null && activeOrgId !== user.orgId) {
        return { kind: 'miss' as const }
      }
      return {
        kind: 'ok' as const,
        home: {
          orgId: o.id,
          orgSlug: o.slug,
          orgType: o.type,
          isAdmin: user.isAdmin,
          isProvider: user.isProvider,
        },
      }
    },
  }
})

const platformType = ORG_TYPE_BY_KEY.get('platform')!.code

function mockDataSource(over: { user: User | null }): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === User) {
        return {
          findOne: async () => {
            return over.user
          },
        }
      }
      return {
        findOne: async () => null,
        find: async () => [],
      }
    },
  } as unknown as DataSource
}

describe('createPrincipalMiddleware', () => {
  beforeEach(() => {
    resolveState.forbidLooseRebuild = false
    resolveState.looseRebuilds = 0
  })

  it('401 without session (not authenticated)', async () => {
    const m = createPrincipalMiddleware(mockDataSource({ user: null }))
    const req = { isAuthenticated: () => false } as Parameters<typeof m>[0]
    const out: { status?: number; body?: unknown } = {}
    const r = {
      status: (n: number) => {
        out.status = n
        return r
      },
      type: () => r,
      json: (b: unknown) => {
        out.body = b
        return r
      },
    } as unknown as Response
    await m(req as unknown as Request, r, () => {})
    expect(out.status).toBe(401)
    expect((out.body as { type: string })?.type).toBe(PROBLEM_TYPES.authRequired)
  })

  it('401 when user is deactivated', async () => {
    const o = new Org()
    o.id = 1
    o.slug = 'o'
    o.type = platformType
    o.deactivatedAt = null
    const u = new User()
    u.id = 5
    u.orgId = 1
    u.slug = 'u'
    u.isAdmin = false
    u.isProvider = false
    u.deactivatedAt = new Date()
    u.org = o
    const m = createPrincipalMiddleware(mockDataSource({ user: u }))
    const req = { isAuthenticated: () => true, user: { id: 5 } } as unknown as Request
    const out: { status?: number; body?: unknown } = {}
    const r = {
      status: (n: number) => {
        out.status = n
        return r
      },
      type: () => r,
      json: (b: unknown) => {
        out.body = b
        return r
      },
    } as unknown as Response
    await m(req, r, () => {})
    expect(out.status).toBe(401)
  })

  it('attaches req.principal when user and org are active', async () => {
    const o = new Org()
    o.id = 7
    o.slug = 'oslug'
    o.type = 2
    o.deactivatedAt = null
    const u = new User()
    u.id = 3
    u.orgId = 7
    u.slug = 'u'
    u.isAdmin = true
    u.isProvider = false
    u.deactivatedAt = null
    u.org = o
    const m = createPrincipalMiddleware(mockDataSource({ user: u }))
    const req: Record<string, unknown> = {
      isAuthenticated: () => true,
      user: { id: 3 },
      session: {},
    }
    const r = { status: () => r, type: () => r, json: () => r } as unknown as Response
    let nexted = false
    await m(req as unknown as Request, r, () => {
      nexted = true
    })
    expect(nexted).toBe(true)
    const rk = roleKeysForUser(2, false, true, false)
    expect((req as { principal: unknown }).principal).toEqual({
      userId: 3,
      orgId: 7,
      orgSlug: 'oslug',
      isAdmin: true,
      isProvider: false,
      roleKeys: rk,
      orgType: 2,
      effectiveOrgId: 7,
      effectiveOrgSlug: 'oslug',
      effectiveOrgType: 2,
      isCrossOrg: false,
      canAccessPhi: true,
      homeUserId: 3,
      homeOrgId: 7,
      homeOrgSlug: 'oslug',
      homeOrgType: 2,
      homeIsAdmin: true,
      homeIsProvider: false,
      homeRoleKeys: rk,
      actingAsUserId: null,
      authn: { method: 'session' },
      nonclinicalScope: { kind: 'none' },
    })
  })

  it('clears invalid activeOrgId when not impersonating', async () => {
    resolveState.forbidLooseRebuild = true
    const o = new Org()
    o.id = 7
    o.slug = 'oslug'
    o.type = 2
    o.deactivatedAt = null
    const u = new User()
    u.id = 3
    u.orgId = 7
    u.slug = 'u'
    u.isAdmin = true
    u.isProvider = false
    u.deactivatedAt = null
    u.org = o
    const m = createPrincipalMiddleware(mockDataSource({ user: u }))
    const session: { activeOrgId?: number; save: (cb: (err?: Error) => void) => void } = {
      activeOrgId: 999,
      save: (cb) => cb(),
    }
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const req: Record<string, unknown> = {
      isAuthenticated: () => true,
      user: { id: 3 },
      session,
      audit: {
        log: async (event: { action: string; details: Record<string, unknown> }) => {
          audits.push(event)
        },
      },
    }
    const out: { status?: number; body?: unknown } = {}
    const r = {
      status: (n: number) => {
        out.status = n
        return r
      },
      type: () => r,
      json: (b: unknown) => {
        out.body = b
        return r
      },
    } as unknown as Response
    let nexted = false
    await m(req as unknown as Request, r, () => {
      nexted = true
    })
    expect(session.activeOrgId).toBeUndefined()
    expect(nexted).toBe(false)
    expect(out.status).toBe(403)
    expect((out.body as { type: string }).type).toBe(PROBLEM_TYPES.activeOrgUnavailable)
    expect((out.body as { detail?: string }).detail).toBeUndefined()
    expect((req as { principal?: unknown }).principal).toBeUndefined()
    expect(resolveState.looseRebuilds).toBe(0)
    expect(audits).toEqual([
      {
        action: 'ACTIVE_ORG_CHANGED',
        resourceType: 'organization',
        resourceId: 999,
        actorUserId: 3,
        actorOrgId: 7,
        details: { fromOrgId: 999, reason: 'membership_revoked' },
      },
    ])
  })

  it('preserves activeOrgId while impersonating', async () => {
    const o = new Org()
    o.id = 7
    o.slug = 'oslug'
    o.type = 2
    o.deactivatedAt = null
    const u = new User()
    u.id = 3
    u.orgId = 7
    u.slug = 'u'
    u.isAdmin = true
    u.isProvider = false
    u.deactivatedAt = null
    u.org = o
    const m = createPrincipalMiddleware(mockDataSource({ user: u }))
    const session: {
      activeOrgId?: number
      actingAsUserId?: number
      save: (cb: (err?: Error) => void) => void
    } = {
      activeOrgId: 999,
      actingAsUserId: 42,
      save: (cb) => cb(),
    }
    const req: Record<string, unknown> = {
      isAuthenticated: () => true,
      user: { id: 3 },
      session,
    }
    const r = { status: () => r, type: () => r, json: () => r } as unknown as Response
    await m(req as unknown as Request, r, () => {})
    expect(session.activeOrgId).toBe(999)
  })
})
