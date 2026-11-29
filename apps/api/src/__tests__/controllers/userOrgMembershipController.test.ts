import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import express, { type Request, type RequestHandler } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createUserOrgMembershipController } from '../../controllers/userOrgMembershipController'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'

vi.mock('../../services/users/DomainMatchValidator', () => ({
  DomainNotAllowedError: class DomainNotAllowedError extends Error {},
  assertEmailMatchesOrgAuthDomain: vi.fn().mockResolvedValue(undefined),
}))

type FindOneWhere = {
  userId?: number
  orgId?: number
  slug?: string
  id?: number
  deactivatedAt?: { _type?: string } | null
}

function isDeactivatedNull(where: Record<string, unknown>): boolean {
  const v = where.deactivatedAt
  if (v == null) {
    return false
  }
  return (
    typeof v === 'object' && '_type' in (v as object) && (v as { _type: string })._type === 'isNull'
  )
}

type Store = {
  orgs: Org[]
  users: User[]
  memberships: UserOrgMembership[]
  dataSource: DataSource
}

function makeStore(seed: { orgs: Org[]; users: User[]; memberships: UserOrgMembership[] }): Store {
  const orgs = [...seed.orgs]
  const users = [...seed.users]
  const memberships = [...seed.memberships]

  function userQueryBuilder() {
    let userSlug: string | null = null
    let orgIdFilter: number | null = null
    const qb = {
      innerJoin: (_t: unknown, _alias: string, _on: string, params?: { orgId?: number }) => {
        if (params?.orgId != null) {
          orgIdFilter = params.orgId
        }
        return qb
      },
      where: (_clause: string, params: { slug: string }) => {
        userSlug = params.slug
        return qb
      },
      getOne: async () => {
        const u = users.find((x) => x.slug === userSlug)
        if (u == null) {
          return null
        }
        if (orgIdFilter != null) {
          const m = memberships.find(
            (mm) => mm.userId === u.id && mm.orgId === orgIdFilter && mm.deactivatedAt == null,
          )
          if (m == null) {
            return null
          }
        }
        return u
      },
    }
    return qb
  }

  const dataSource = {
    getRepository(entity: EntityTarget<object>) {
      if (entity === Org) {
        return {
          findOne: async ({ where: w }: { where: FindOneWhere }) => {
            const slug = w.slug
            const id = w.id
            return (
              orgs.find(
                (o) =>
                  (slug == null || o.slug === slug) &&
                  (id == null || o.id === id) &&
                  (!isDeactivatedNull(w as Record<string, unknown>) || o.deactivatedAt == null),
              ) ?? null
            )
          },
          find: async ({ where: w }: { where: unknown }) => {
            const list = Array.isArray(w) ? (w as Array<{ id?: number }>) : [w as { id?: number }]
            const ids = list.map((r) => r.id).filter((v): v is number => typeof v === 'number')
            if (ids.length === 0) {
              return [...orgs]
            }
            return orgs.filter((o) => ids.includes(o.id))
          },
        }
      }
      if (entity === User) {
        return {
          createQueryBuilder: () => userQueryBuilder(),
          findOne: async ({ where: w }: { where: FindOneWhere }) => {
            return users.find((u) => u.id === w.id) ?? null
          },
        }
      }
      if (entity === UserOrgMembership) {
        return {
          find: async ({ where: w }: { where: { userId?: number } }) => {
            let rows = [...memberships]
            if (w.userId != null) {
              rows = rows.filter((m) => m.userId === w.userId)
            }
            return rows
          },
          findOne: async ({ where: w }: { where: FindOneWhere }) => {
            return (
              memberships.find(
                (m) =>
                  (w.userId == null || m.userId === w.userId) &&
                  (w.orgId == null || m.orgId === w.orgId) &&
                  (!isDeactivatedNull(w as Record<string, unknown>) || m.deactivatedAt == null),
              ) ?? null
            )
          },
          count: async ({ where: w }: { where: FindOneWhere }) => {
            return memberships.filter(
              (m) =>
                (w.userId == null || m.userId === w.userId) &&
                (!isDeactivatedNull(w as Record<string, unknown>) || m.deactivatedAt == null),
            ).length
          },
          create: (data: Partial<UserOrgMembership>) =>
            Object.assign(new UserOrgMembership(), data),
          save: async (m: UserOrgMembership) => {
            const i = memberships.findIndex((x) => x.userId === m.userId && x.orgId === m.orgId)
            const now = new Date()
            if (i >= 0) {
              memberships[i] = { ...memberships[i]!, ...m, updatedAt: now } as UserOrgMembership
              return memberships[i]!
            }
            const base = Object.assign(new UserOrgMembership(), m)
            base.createdAt = base.createdAt ?? now
            base.updatedAt = base.updatedAt ?? now
            base.deactivatedAt = base.deactivatedAt ?? null
            memberships.push(base)
            return base
          },
          update: async () => ({}) as never,
        }
      }
      return {
        find: async () => [],
        findOne: async () => null,
        delete: async () => ({}) as never,
        insert: async () => ({}) as never,
      }
    },
    transaction: async (
      fn: (m: {
        getRepository: DataSource['getRepository']
        save: (e: unknown) => Promise<unknown>
        insert: (e: unknown, v: unknown) => Promise<unknown>
      }) => Promise<unknown>,
    ) =>
      fn({
        getRepository: (e) => dataSource.getRepository(e),
        save: async (entity: unknown) => {
          if (entity instanceof UserOrgMembership) {
            return dataSource.getRepository(UserOrgMembership).save(entity)
          }
          return entity
        },
        insert: async () => ({}) as never,
      }),
  } as unknown as DataSource

  return { orgs, users, memberships, dataSource }
}

function makeUser(id: number, slug: string, orgId: number, email: string): User {
  return Object.assign(new User(), {
    id,
    slug,
    email,
    firstName: 'F',
    lastName: 'L',
    orgId,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    deactivatedAt: null,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
}

function makeOrg(id: number, slug: string, type = 2, isPracticeGroup = false): Org {
  return Object.assign(new Org(), {
    id,
    slug,
    name: `Org ${slug}`,
    type,
    isHipaaCe: false,
    isPracticeGroup,
    deactivatedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
}

function makeMembership(
  userId: number,
  orgId: number,
  overrides: Partial<UserOrgMembership> = {},
): UserOrgMembership {
  return Object.assign(new UserOrgMembership(), {
    userId,
    orgId,
    isAdmin: false,
    isProvider: false,
    nonclinicalScope: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    deactivatedAt: null,
    ...overrides,
  })
}

function adminPrincipal(effectiveOrgId: number): Principal {
  return testPrincipal({
    userId: 99,
    orgId: effectiveOrgId,
    orgSlug: 'admin-home',
    orgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    isAdmin: true,
    effectiveOrgId,
    effectiveOrgSlug: 'admin-home',
    effectiveOrgType: 2,
  })
}

function customerAdminPrincipal(effectiveOrgId: number): Principal {
  return testPrincipal({
    userId: 99,
    orgId: effectiveOrgId,
    orgSlug: 'admin-home',
    orgType: 2,
    homeOrgType: 2,
    isAdmin: true,
    effectiveOrgId,
    effectiveOrgSlug: 'admin-home',
    effectiveOrgType: 2,
  })
}

function makeApp(dataSource: DataSource, principal: Principal) {
  const auditLog: unknown[] = []
  const audit = {
    log: vi.fn(async (e: unknown) => {
      auditLog.push(e)
    }),
  }
  const c = createUserOrgMembershipController(dataSource)
  const app = express()
  app.use(express.json())
  app.use(((req, _res, next) => {
    ;(req as Request & { principal?: Principal }).principal = principal
    ;(req as Request & { audit?: AuditLogWriter }).audit = audit as unknown as AuditLogWriter
    next()
  }) as RequestHandler)
  app.get('/api/users/:slug/memberships', c.list)
  app.post('/api/users/:slug/memberships', c.create)
  app.patch('/api/users/:slug/memberships/:orgSlug', c.patch)
  app.delete('/api/users/:slug/memberships/:orgSlug', c.remove)
  return { app, auditLog }
}

describe('userOrgMembershipController', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /api/users/:slug/memberships', () => {
    it('returns memberships for a user visible in the effective org', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), makeMembership(5, 20)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).get('/api/users/u5/memberships')
      expect(res.status).toBe(200)
      expect(res.body.memberships).toHaveLength(2)
      const slugs = (res.body.memberships as Array<{ orgSlug: string }>).map((m) => m.orgSlug)
      expect(slugs).toContain('acme')
      expect(slugs).toContain('beta')
    })

    it('returns 404 when the user is not a member of the effective org', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 20)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).get('/api/users/u5/memberships')
      expect(res.status).toBe(404)
    })
  })

  describe('POST /api/users/:slug/memberships', () => {
    it('adds a new active membership and audits MEMBERSHIP_ADDED', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10)],
      })
      const { app, auditLog } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app)
        .post('/api/users/u5/memberships')
        .send({ orgSlug: 'beta', isAdmin: true, isProvider: false })
      expect(res.status).toBe(201)
      expect(res.body.orgSlug).toBe('beta')
      expect(res.body.isAdmin).toBe(true)
      expect(store.memberships.some((m) => m.userId === 5 && m.orgId === 20)).toBe(true)
      expect(auditLog.some((e) => (e as { action: string }).action === 'MEMBERSHIP_ADDED')).toBe(
        true,
      )
    })

    it('reactivates a previously deactivated membership', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const deactivated = makeMembership(5, 20, { deactivatedAt: new Date('2024-01-01') })
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), deactivated],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).post('/api/users/u5/memberships').send({ orgSlug: 'beta' })
      expect(res.status).toBe(201)
      expect(res.body.deactivatedAt).toBeNull()
    })

    it('returns 409 when an active membership already exists', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), makeMembership(5, 20)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).post('/api/users/u5/memberships').send({ orgSlug: 'beta' })
      expect(res.status).toBe(409)
    })

    it('rejects isProvider=true for a non-practice org with 422 invalid-role', async () => {
      const acme = makeOrg(10, 'acme', 2)
      const network = makeOrg(30, 'netcorp', 1)
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, network],
        users: [user],
        memberships: [makeMembership(5, 10)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app)
        .post('/api/users/u5/memberships')
        .send({ orgSlug: 'netcorp', isProvider: true })
      expect(res.status).toBe(422)
    })
  })

  describe('PATCH /api/users/:slug/memberships/:orgSlug', () => {
    it('updates flags and audits MEMBERSHIP_UPDATED', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), makeMembership(5, 20)],
      })
      const { app, auditLog } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).patch('/api/users/u5/memberships/beta').send({ isAdmin: true })
      expect(res.status).toBe(200)
      expect(res.body.isAdmin).toBe(true)
      expect(auditLog.some((e) => (e as { action: string }).action === 'MEMBERSHIP_UPDATED')).toBe(
        true,
      )
    })

    it('rejects empty patch body with 400', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), makeMembership(5, 20)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).patch('/api/users/u5/memberships/beta').send({})
      expect(res.status).toBe(400)
    })
  })

  describe('DELETE /api/users/:slug/memberships/:orgSlug', () => {
    it('soft-deactivates a membership and audits MEMBERSHIP_REMOVED', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), makeMembership(5, 20)],
      })
      const { app, auditLog } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).delete('/api/users/u5/memberships/beta')
      expect(res.status).toBe(204)
      const target = store.memberships.find((m) => m.orgId === 20)!
      expect(target.deactivatedAt).not.toBeNull()
      expect(auditLog.some((e) => (e as { action: string }).action === 'MEMBERSHIP_REMOVED')).toBe(
        true,
      )
    })

    it('returns 409 when removing the user’s home-org membership', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10), makeMembership(5, 20)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).delete('/api/users/u5/memberships/acme')
      expect(res.status).toBe(409)
      const home = store.memberships.find((m) => m.orgId === 10)!
      expect(home.deactivatedAt).toBeNull()
    })

    it('returns 409 when removing the user’s last active membership', async () => {
      const acme = makeOrg(10, 'acme')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme],
        users: [user],
        memberships: [makeMembership(5, 10)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).delete('/api/users/u5/memberships/acme')
      expect(res.status).toBe(409)
    })
  })

  describe('QVR-261-AC4 & QVR-261-AC8: practice-group Provider flag & explicit re-add', () => {
    it('allows isProvider=true on a practice-group membership (POST and PATCH) and rejects regular Network with 422', async () => {
      const acme = makeOrg(10, 'acme', 2, false)
      const pg = makeOrg(20, 'pgone', 1, true)
      const net = makeOrg(30, 'plainnet', 1, false)
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, pg, net],
        users: [user],
        memberships: [makeMembership(5, 10)],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const createPg = await request(app)
        .post('/api/users/u5/memberships')
        .send({ orgSlug: 'pgone', isAdmin: false, isProvider: true })
      expect(createPg.status).toBe(201)
      expect(createPg.body.isProvider).toBe(true)

      const patchPg = await request(app)
        .patch('/api/users/u5/memberships/pgone')
        .send({ isProvider: false })
      expect(patchPg.status).toBe(200)
      expect(patchPg.body.isProvider).toBe(false)

      const createNet = await request(app)
        .post('/api/users/u5/memberships')
        .send({ orgSlug: 'plainnet', isAdmin: false, isProvider: true })
      expect(createNet.status).toBe(422)
      expect(createNet.body.type).toBe('/problems/invalid-role')
      expect(createNet.body.detail).toBe(
        'The provider flag is only valid for practice and practice-group organizations.',
      )

      const createNetNonProvider = await request(app)
        .post('/api/users/u5/memberships')
        .send({ orgSlug: 'plainnet', isAdmin: false, isProvider: false })
      expect(createNetNonProvider.status).toBe(201)

      const patchNet = await request(app)
        .patch('/api/users/u5/memberships/plainnet')
        .send({ isProvider: true })
      expect(patchNet.status).toBe(422)
      expect(patchNet.body.detail).toBe(
        'The provider flag is only valid for practice and practice-group organizations.',
      )
    })

    it('Q-4 explicit re-add: POST /memberships omitting isProvider on a deactivated practice-group Provider resets isProvider to false (PCC)', async () => {
      const acme = makeOrg(10, 'acme', 2, false)
      const pg = makeOrg(20, 'pgone', 1, true)
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, pg],
        users: [user],
        memberships: [
          makeMembership(5, 10),
          makeMembership(5, 20, {
            isProvider: true,
            deactivatedAt: new Date('2026-01-01T00:00:00Z'),
          }),
        ],
      })
      const { app } = makeApp(store.dataSource, adminPrincipal(10))

      const res = await request(app).post('/api/users/u5/memberships').send({ orgSlug: 'pgone' })
      expect(res.status).toBe(201)
      expect(res.body.isProvider).toBe(false)
      expect(store.memberships.find((m) => m.orgId === 20)?.isProvider).toBe(false)
    })

    it('QVR-171 R13 refuses customer admin managing a membership in an org they do not administer', async () => {
      const acme = makeOrg(10, 'acme')
      const beta = makeOrg(20, 'beta')
      const user = makeUser(5, 'u5', 10, 'u5@acme.com')
      const store = makeStore({
        orgs: [acme, beta],
        users: [user],
        memberships: [makeMembership(5, 10)],
      })
      const { app, auditLog } = makeApp(store.dataSource, customerAdminPrincipal(10))

      const res = await request(app)
        .post('/api/users/u5/memberships')
        .send({ orgSlug: 'beta', isAdmin: false, isProvider: false })
      expect(res.status).toBe(403)
      expect(auditLog.some((e) => (e as { action: string }).action === 'AUTHZ_FORBIDDEN')).toBe(
        true,
      )
    })
  })
})
