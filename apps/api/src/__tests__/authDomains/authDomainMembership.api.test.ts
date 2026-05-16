import express, { type Request, type RequestHandler } from 'express'
import { Router } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { Org } from '../../entities/Org'
import { createAuthDomainMembershipController } from '../../controllers/authDomainMembershipController'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'

type Membership = AuthDomainOrgMembership

function isDeactivatedNull(where: Record<string, unknown>): boolean {
  const v = where.deactivatedAt
  if (v == null) {
    return true
  }
  return (
    typeof v === 'object' &&
    v != null &&
    '_type' in v &&
    (v as { _type: string })._type === 'isNull'
  )
}

function makeStore(seed: { orgs: Org[]; authDomains: AuthDomain[]; memberships: Membership[] }) {
  const orgs = [...seed.orgs]
  const authDomains = [...seed.authDomains]
  const memberships = [...seed.memberships]

  const dataSource = {
    getRepository(entity: EntityTarget<object>) {
      if (entity === Org) {
        return {
          findOne: async ({ where: w }: { where: { slug?: string; id?: number } }) => {
            let rows = [...orgs]
            if (w.slug != null) {
              rows = rows.filter((o) => o.slug === w.slug)
            }
            if (w.id != null) {
              rows = rows.filter((o) => o.id === w.id)
            }
            if (isDeactivatedNull(w as Record<string, unknown>)) {
              rows = rows.filter((o) => o.deactivatedAt == null)
            }
            return rows[0] ?? null
          },
          find: async ({ where: w }: { where: { id?: { _type: string; _value: number[] } } }) => {
            const idIn =
              w.id != null && typeof w.id === 'object' && '_value' in w.id
                ? (w.id._value as number[])
                : null
            return orgs.filter((o) => idIn == null || idIn.includes(o.id))
          },
        }
      }
      if (entity === AuthDomain) {
        return {
          findOne: async ({ where: w }: { where: Record<string, unknown> }) => {
            let rows = [...authDomains]
            if (typeof w.slug === 'string') {
              rows = rows.filter((d) => d.slug === w.slug)
            }
            if (typeof w.id === 'number') {
              rows = rows.filter((d) => d.id === w.id)
            }
            if (isDeactivatedNull(w)) {
              rows = rows.filter((d) => d.deactivatedAt == null)
            }
            return rows[0] ?? null
          },
        }
      }
      if (entity === AuthDomainOrgMembership) {
        return {
          find: async ({
            where: w,
            order: _o,
          }: {
            where: { authDomainId?: number }
            order?: Record<string, string>
          }) => {
            let rows = [...memberships]
            if (w.authDomainId != null) {
              rows = rows.filter((m) => m.authDomainId === w.authDomainId)
            }
            return rows.sort((a, b) => {
              if (a.isOwner !== b.isOwner) {
                return a.isOwner ? -1 : 1
              }
              return a.createdAt.getTime() - b.createdAt.getTime()
            })
          },
          findOne: async ({
            where: w,
          }: {
            where: { authDomainId?: number; orgId?: number; isOwner?: boolean }
          }) =>
            memberships.find(
              (m) =>
                (w.authDomainId == null || m.authDomainId === w.authDomainId) &&
                (w.orgId == null || m.orgId === w.orgId) &&
                (w.isOwner == null || m.isOwner === w.isOwner),
            ) ?? null,
          create: (data: Partial<Membership>) => Object.assign(new AuthDomainOrgMembership(), data),
          save: async (m: Membership) => {
            const i = memberships.findIndex(
              (x) => x.authDomainId === m.authDomainId && x.orgId === m.orgId,
            )
            if (i >= 0) {
              memberships[i] = m
            } else {
              m.createdAt = m.createdAt ?? new Date()
              memberships.push(m)
            }
            return m
          },
          delete: async (criteria: { authDomainId: number; orgId: number }) => {
            const i = memberships.findIndex(
              (x) => x.authDomainId === criteria.authDomainId && x.orgId === criteria.orgId,
            )
            if (i >= 0) {
              memberships.splice(i, 1)
            }
            return { affected: i >= 0 ? 1 : 0 }
          },
          createQueryBuilder: () => {
            let authDomainId: number | undefined
            let exceptOrgId: number | undefined
            let updatePartial: Partial<Membership> = {}
            const chain = {
              andWhere: (_c: string, params?: { exceptOrgId?: number }) => {
                if (params?.exceptOrgId != null) {
                  exceptOrgId = params.exceptOrgId
                }
                return chain
              },
              execute: async () => {
                for (const m of memberships) {
                  if (authDomainId != null && m.authDomainId !== authDomainId) {
                    continue
                  }
                  if (exceptOrgId != null && m.orgId === exceptOrgId) {
                    continue
                  }
                  Object.assign(m, updatePartial)
                }
              },
            }
            return {
              update: () => ({
                set: (partial: Partial<Membership>) => {
                  updatePartial = partial
                  return {
                    where: (_clause: string, params: { authDomainId: number }) => {
                      authDomainId = params.authDomainId
                      return chain
                    },
                  }
                },
              }),
            }
          },
        }
      }
      throw new Error(`unexpected entity ${String(entity)}`)
    },
    transaction: async (
      fn: (m: { getRepository: DataSource['getRepository'] }) => Promise<unknown>,
    ) => fn({ getRepository: (e) => dataSource.getRepository(e) }),
  } as unknown as DataSource

  return { orgs, authDomains, memberships, dataSource }
}

const platformP: Principal = testPrincipal({
  userId: 1,
  orgId: 1,
  orgSlug: 'platform',
  isAdmin: true,
  isProvider: false,
  roleKeys: ['platform_admin'],
  orgType: 0,
  effectiveOrgId: 1,
  effectiveOrgSlug: 'platform',
  effectiveOrgType: 0,
  isCrossOrg: false,
  canAccessPhi: true,
  homeOrgType: 0,
  homeIsAdmin: true,
})

function makeApp(dataSource: DataSource) {
  const auditLog: unknown[] = []
  const audit = {
    log: vi.fn(async (e: unknown) => {
      auditLog.push(e)
    }),
  }
  const c = createAuthDomainMembershipController(dataSource)
  const r = Router()
  r.get('/auth-domains/:slug/memberships', c.list)
  r.post('/auth-domains/:slug/memberships', c.create)
  r.patch('/auth-domains/:slug/memberships/:orgSlug', c.patch)
  r.delete('/auth-domains/:slug/memberships/:orgSlug', c.remove)
  const app = express()
  app.use(express.json())
  app.use(((req, _res, next) => {
    ;(req as Request & { principal?: Principal }).principal = platformP
    ;(req as Request & { audit?: AuditLogWriter }).audit = audit as unknown as AuditLogWriter
    next()
  }) as RequestHandler)
  app.use(r)
  return { app, auditLog }
}

function makeAuthDomain(overrides: Partial<AuthDomain> = {}): AuthDomain {
  return Object.assign(new AuthDomain(), {
    id: 1,
    slug: 'adacme',
    orgId: 10,
    domain: 'acme.com',
    providerType: 'google_workspace',
    cognitoIdpName: null,
    providerConfig: {},
    verificationToken: null,
    verifiedAt: new Date(),
    syncStatus: 'active',
    allowJitProvisioning: true,
    emailOtpLoginEnabled: false,
    deactivatedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  })
}

function makeOrg(id: number, slug: string, overrides: Partial<Org> = {}): Org {
  return Object.assign(new Org(), {
    id,
    slug,
    name: `Org ${slug}`,
    type: 1,
    isHipaaCe: false,
    deactivatedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  })
}

function makeMembership(
  overrides: Partial<Membership> & Pick<Membership, 'authDomainId' | 'orgId'>,
): Membership {
  return Object.assign(new AuthDomainOrgMembership(), {
    isOwner: false,
    jitEnabled: false,
    isPrimaryForJit: false,
    createdAt: new Date(),
    ...overrides,
  })
}

describe('auth domain membership HTTP handlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET /auth-domains/:slug/memberships', () => {
    it('returns memberships ordered owner-first', async () => {
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'cotenant')
      const ad = makeAuthDomain()
      const { dataSource } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({
            authDomainId: 1,
            orgId: 20,
            isOwner: false,
            jitEnabled: true,
            isPrimaryForJit: false,
            createdAt: new Date('2024-02-01'),
          }),
          makeMembership({
            authDomainId: 1,
            orgId: 10,
            isOwner: true,
            jitEnabled: true,
            isPrimaryForJit: true,
            createdAt: new Date('2024-01-01'),
          }),
        ],
      })

      const { app } = makeApp(dataSource)
      const res = await request(app).get('/auth-domains/adacme/memberships')
      expect(res.status).toBe(200)
      expect(res.body.memberships).toHaveLength(2)
      expect(res.body.memberships[0].orgSlug).toBe('acme')
      expect(res.body.memberships[0].isOwner).toBe(true)
      expect(res.body.memberships[1].orgSlug).toBe('cotenant')
    })

    it('returns 404 when auth domain slug is unknown', async () => {
      const { dataSource } = makeStore({ orgs: [], authDomains: [], memberships: [] })
      const { app } = makeApp(dataSource)
      const res = await request(app).get('/auth-domains/missing/memberships')
      expect(res.status).toBe(404)
    })
  })

  describe('POST /auth-domains/:slug/memberships', () => {
    it('adds a co-tenant and emits AUTH_DOMAIN_MEMBERSHIP_ADDED audit', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource, memberships } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({
            authDomainId: 1,
            orgId: 10,
            isOwner: true,
            jitEnabled: true,
            isPrimaryForJit: true,
          }),
        ],
      })

      const { app, auditLog } = makeApp(dataSource)
      const res = await request(app)
        .post('/auth-domains/adacme/memberships')
        .send({ orgSlug: 'buyers', jitEnabled: true, isPrimaryForJit: false })
      expect(res.status).toBe(201)
      expect(res.body.orgSlug).toBe('buyers')
      expect(res.body.isOwner).toBe(false)
      expect(memberships).toHaveLength(2)
      expect(
        auditLog.some((e) => (e as { action: string }).action === 'AUTH_DOMAIN_MEMBERSHIP_ADDED'),
      ).toBe(true)
    })

    it('rejects adding the owning org again with 409', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const { dataSource } = makeStore({
        orgs: [owner],
        authDomains: [ad],
        memberships: [makeMembership({ authDomainId: 1, orgId: 10, isOwner: true })],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .post('/auth-domains/adacme/memberships')
        .send({ orgSlug: 'acme' })
      expect(res.status).toBe(409)
    })

    it('rejects duplicate co-tenant membership with 409', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({ authDomainId: 1, orgId: 10, isOwner: true }),
          makeMembership({ authDomainId: 1, orgId: 20, isOwner: false }),
        ],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .post('/auth-domains/adacme/memberships')
        .send({ orgSlug: 'buyers' })
      expect(res.status).toBe(409)
    })

    it('rejects isPrimaryForJit=true without jitEnabled=true', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [makeMembership({ authDomainId: 1, orgId: 10, isOwner: true })],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .post('/auth-domains/adacme/memberships')
        .send({ orgSlug: 'buyers', jitEnabled: false, isPrimaryForJit: true })
      expect(res.status).toBe(400)
    })

    it('clears the previous primary when adding a new primary', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource, memberships } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({
            authDomainId: 1,
            orgId: 10,
            isOwner: true,
            jitEnabled: true,
            isPrimaryForJit: true,
          }),
        ],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .post('/auth-domains/adacme/memberships')
        .send({ orgSlug: 'buyers', jitEnabled: true, isPrimaryForJit: true })
      expect(res.status).toBe(201)
      const owner1 = memberships.find((m) => m.orgId === 10)!
      const buyers = memberships.find((m) => m.orgId === 20)!
      expect(owner1.isPrimaryForJit).toBe(false)
      expect(buyers.isPrimaryForJit).toBe(true)
    })
  })

  describe('PATCH /auth-domains/:slug/memberships/:orgSlug', () => {
    it('toggles jitEnabled and audits AUTH_DOMAIN_MEMBERSHIP_UPDATED', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource, memberships } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({ authDomainId: 1, orgId: 10, isOwner: true }),
          makeMembership({ authDomainId: 1, orgId: 20, isOwner: false, jitEnabled: false }),
        ],
      })
      const { app, auditLog } = makeApp(dataSource)
      const res = await request(app)
        .patch('/auth-domains/adacme/memberships/buyers')
        .send({ jitEnabled: true })
      expect(res.status).toBe(200)
      expect(res.body.jitEnabled).toBe(true)
      expect(memberships.find((m) => m.orgId === 20)!.jitEnabled).toBe(true)
      const updated = (
        auditLog as Array<{ action: string; details: Record<string, unknown> }>
      ).find((e) => e.action === 'AUTH_DOMAIN_MEMBERSHIP_UPDATED')
      expect(updated?.details.changed).toContain('jitEnabled')
    })

    it('rejects modifying the owner membership with 409', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const { dataSource, memberships } = makeStore({
        orgs: [owner],
        authDomains: [ad],
        memberships: [
          makeMembership({
            authDomainId: 1,
            orgId: 10,
            isOwner: true,
            jitEnabled: true,
            isPrimaryForJit: true,
          }),
        ],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .patch('/auth-domains/adacme/memberships/acme')
        .send({ jitEnabled: false })
      expect(res.status).toBe(409)
      expect(memberships[0]!.jitEnabled).toBe(true)
    })

    it('rejects isPrimaryForJit=true without jitEnabled=true', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({ authDomainId: 1, orgId: 10, isOwner: true }),
          makeMembership({ authDomainId: 1, orgId: 20, isOwner: false, jitEnabled: false }),
        ],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .patch('/auth-domains/adacme/memberships/buyers')
        .send({ isPrimaryForJit: true })
      expect(res.status).toBe(400)
    })

    it('clears the previous primary on a primary switch', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource, memberships } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({
            authDomainId: 1,
            orgId: 10,
            isOwner: true,
            jitEnabled: true,
            isPrimaryForJit: true,
          }),
          makeMembership({
            authDomainId: 1,
            orgId: 20,
            isOwner: false,
            jitEnabled: true,
            isPrimaryForJit: false,
          }),
        ],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .patch('/auth-domains/adacme/memberships/buyers')
        .send({ isPrimaryForJit: true })
      expect(res.status).toBe(200)
      expect(memberships.find((m) => m.orgId === 10)!.isPrimaryForJit).toBe(false)
      expect(memberships.find((m) => m.orgId === 20)!.isPrimaryForJit).toBe(true)
    })

    it('disables isPrimaryForJit automatically when jitEnabled is set to false', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource, memberships } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({ authDomainId: 1, orgId: 10, isOwner: true }),
          makeMembership({
            authDomainId: 1,
            orgId: 20,
            isOwner: false,
            jitEnabled: true,
            isPrimaryForJit: true,
          }),
        ],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app)
        .patch('/auth-domains/adacme/memberships/buyers')
        .send({ jitEnabled: false })
      expect(res.status).toBe(200)
      const buyers = memberships.find((m) => m.orgId === 20)!
      expect(buyers.jitEnabled).toBe(false)
      expect(buyers.isPrimaryForJit).toBe(false)
    })
  })

  describe('DELETE /auth-domains/:slug/memberships/:orgSlug', () => {
    it('removes a co-tenant and audits AUTH_DOMAIN_MEMBERSHIP_REMOVED', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const cotenant = makeOrg(20, 'buyers')
      const { dataSource, memberships } = makeStore({
        orgs: [owner, cotenant],
        authDomains: [ad],
        memberships: [
          makeMembership({ authDomainId: 1, orgId: 10, isOwner: true }),
          makeMembership({ authDomainId: 1, orgId: 20, isOwner: false }),
        ],
      })
      const { app, auditLog } = makeApp(dataSource)
      const res = await request(app).delete('/auth-domains/adacme/memberships/buyers')
      expect(res.status).toBe(204)
      expect(memberships).toHaveLength(1)
      expect(
        auditLog.some((e) => (e as { action: string }).action === 'AUTH_DOMAIN_MEMBERSHIP_REMOVED'),
      ).toBe(true)
    })

    it('refuses to remove the owner membership', async () => {
      const ad = makeAuthDomain()
      const owner = makeOrg(10, 'acme')
      const { dataSource, memberships } = makeStore({
        orgs: [owner],
        authDomains: [ad],
        memberships: [makeMembership({ authDomainId: 1, orgId: 10, isOwner: true })],
      })
      const { app } = makeApp(dataSource)
      const res = await request(app).delete('/auth-domains/adacme/memberships/acme')
      expect(res.status).toBe(409)
      expect(memberships).toHaveLength(1)
    })
  })
})
