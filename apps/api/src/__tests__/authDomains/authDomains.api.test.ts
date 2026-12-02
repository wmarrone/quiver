import express, { type RequestHandler } from 'express'
import { Router } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EntityTarget } from 'typeorm'
import type { DataSource } from 'typeorm'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { Org } from '../../entities/Org'
import { createAuthDomainController } from '../../controllers/authDomainController'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type { AuthDomainSyncService } from '../../services/authDomainSync/AuthDomainSyncService'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'

const verifyTxt = vi.hoisted(() => vi.fn())
const encryptField = vi.hoisted(() => vi.fn().mockResolvedValue('v1:client-secret-ciphertext'))

vi.mock('../../services/authDomainSync/DnsVerifier', () => ({
  verifyAuthDomainTxtRecord: verifyTxt,
}))

vi.mock('@quiver/types', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- vitest importOriginal typing
  const actual = await importOriginal<typeof import('@quiver/types')>()
  return {
    ...actual,
    generateSlug: () => 'fixedslugzzzzzzzzzzzzzzzz',
  }
})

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

function cloneAd(d: AuthDomain): AuthDomain {
  const c = Object.assign(new AuthDomain(), d)
  c.createdAt = new Date(d.createdAt)
  c.updatedAt = new Date(d.updatedAt)
  if (d.verifiedAt) {
    c.verifiedAt = new Date(d.verifiedAt)
  }
  if (d.deactivatedAt) {
    c.deactivatedAt = new Date(d.deactivatedAt)
  }
  return c
}

function makeStore() {
  const orgs: Org[] = []
  const domains: AuthDomain[] = []
  const memberships: AuthDomainOrgMembership[] = []
  let nextOrgId = 1
  let nextAdId = 1

  const dataSource = {
    getRepository(entity: EntityTarget<object>) {
      if (entity === Org) {
        return {
          findOne: async ({ where: w }: { where: { slug?: string } }) =>
            orgs.find((o) => o.slug === w.slug) ?? null,
          save: async (o: Org) => {
            if (!o.id) {
              o.id = nextOrgId++
            }
            const i = orgs.findIndex((x) => x.id === o.id)
            if (i >= 0) {
              orgs[i] = o
            } else {
              orgs.push(o)
            }
            return o
          },
        }
      }
      if (entity === AuthDomain) {
        const findOne = async ({ where: w }: { where: Record<string, unknown> }) => {
          let rows = [...domains]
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
        }
        return {
          find: async ({
            where: w,
            order,
          }: {
            where: { orgId?: number; deactivatedAt?: unknown }
            order?: { domain: string }
          }) => {
            let rows = domains.filter((d) => d.deactivatedAt == null)
            if (w.orgId != null) {
              rows = rows.filter((d) => d.orgId === w.orgId)
            }
            if (isDeactivatedNull(w as Record<string, unknown>)) {
              rows = rows.filter((d) => d.deactivatedAt == null)
            }
            if (order?.domain === 'ASC') {
              rows.sort((a, b) => a.domain.localeCompare(b.domain))
            }
            return rows
          },
          findOne,
          findOneOrFail: async (opts: { where: Record<string, unknown> }) => {
            const r = await findOne(opts)
            if (r == null) {
              throw new Error('not found')
            }
            return r
          },
          save: async (ad: AuthDomain) => {
            const now = new Date()
            ad.allowJitProvisioning = ad.allowJitProvisioning ?? false
            ad.emailOtpLoginEnabled = ad.emailOtpLoginEnabled ?? false
            if (!ad.id) {
              ad.id = nextAdId++
              ad.createdAt = ad.createdAt ?? now
              ad.updatedAt = ad.updatedAt ?? now
              domains.push(ad)
            } else {
              const i = domains.findIndex((d) => d.id === ad.id)
              if (i >= 0) {
                ad.updatedAt = now
                domains[i] = ad
              }
            }
            return ad
          },
          update: async (criteria: { id: number }, partial: Record<string, unknown>) => {
            const row = domains.find((d) => d.id === criteria.id)
            if (row == null) {
              return
            }
            for (const [k, v] of Object.entries(partial)) {
              if (k === 'updatedAt' && v instanceof Date) {
                row.updatedAt = v
              } else if (k === 'verifiedAt' && v instanceof Date) {
                row.verifiedAt = v
              } else if (k === 'deactivatedAt' && v instanceof Date) {
                row.deactivatedAt = v
              } else if (k in row) {
                ;(row as unknown as Record<string, unknown>)[k] = v
              }
            }
          },
          createQueryBuilder: () => {
            let slugs: string[] | null = null
            const chain = {
              select: () => chain,
              where: (_clause: string, params?: { slugs?: string[] }) => {
                if (Array.isArray(params?.slugs)) {
                  slugs = params.slugs
                }
                return chain
              },
              getMany: async () => {
                if (slugs == null) return [...domains]
                return domains.filter((d) => slugs!.includes(d.slug))
              },
            }
            return chain
          },
        }
      }
      if (entity === AuthDomainOrgMembership) {
        return {
          findOne: async ({
            where: w,
          }: {
            where: { authDomainId?: number; orgId?: number; isOwner?: boolean }
          }) => {
            return (
              memberships.find((m) => {
                if (w.authDomainId != null && m.authDomainId !== w.authDomainId) {
                  return false
                }
                if (w.orgId != null && m.orgId !== w.orgId) {
                  return false
                }
                if (w.isOwner != null && m.isOwner !== w.isOwner) {
                  return false
                }
                return true
              }) ?? null
            )
          },
          create: (data: Partial<AuthDomainOrgMembership>) =>
            Object.assign(new AuthDomainOrgMembership(), data),
          save: async (m: AuthDomainOrgMembership) => {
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
          createQueryBuilder: () => {
            let authDomainId: number | undefined
            let exceptOrgId: number | undefined
            let updatePartial: Partial<AuthDomainOrgMembership> = {}
            const apply = (partial: Partial<AuthDomainOrgMembership>) => {
              for (const m of memberships) {
                if (authDomainId != null && m.authDomainId !== authDomainId) {
                  continue
                }
                if (exceptOrgId != null && m.orgId === exceptOrgId) {
                  continue
                }
                Object.assign(m, partial)
              }
            }
            const chain = {
              andWhere: (_c: string, params?: { exceptOrgId: number }) => {
                if (params?.exceptOrgId != null) {
                  exceptOrgId = params.exceptOrgId
                }
                return chain
              },
              execute: async () => {
                apply(updatePartial)
              },
            }
            return {
              update: () => ({
                set: (partial: Partial<AuthDomainOrgMembership>) => {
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
    ) => {
      const backupDomains = domains.map(cloneAd)
      const backupMemberships = memberships.map((m) => ({ ...m }))
      try {
        return await fn({ getRepository: (e) => dataSource.getRepository(e) })
      } catch (e) {
        domains.length = 0
        domains.push(...backupDomains.map(cloneAd))
        memberships.length = 0
        memberships.push(...backupMemberships)
        throw e
      }
    },
  } as unknown as DataSource

  return { orgs, domains, dataSource }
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

function makeApp(
  dataSource: DataSource,
  sync: Pick<
    AuthDomainSyncService,
    'provisionAfterVerify' | 'updateCognitoIdp' | 'deleteCognitoIdp' | 'listDrift'
  > &
    Partial<Pick<AuthDomainSyncService, 'repairAppClientIdpAttachments'>>,
) {
  const auditLog: unknown[] = []
  const audit = {
    log: vi.fn(async (e: unknown) => {
      auditLog.push(e)
    }),
  }
  const fullSync = {
    repairAppClientIdpAttachments: vi.fn().mockResolvedValue({ repaired: [], errors: [] }),
    ...sync,
  }
  const c = createAuthDomainController({
    dataSource,
    encryptedFields: {
      encrypt: encryptField,
      decrypt: vi.fn(),
    } as unknown as EncryptedFieldService,
    sync: fullSync as AuthDomainSyncService,
  })
  const r = Router()
  r.get('/orgs/:orgSlug/auth-domains', c.listByOrg)
  r.post('/orgs/:orgSlug/auth-domains', c.createForOrg)
  r.get('/auth-domains/:slug', c.getBySlug)
  r.patch('/auth-domains/:slug', c.patchBySlug)
  r.delete('/auth-domains/:slug', c.deleteBySlug)
  r.post('/auth-domains/:slug/verify', c.verifyBySlug)
  r.post('/internal/auth-domains/reconcile', c.reconcile)
  const app = express()
  app.use(express.json())
  app.use(((req, _res, next) => {
    ;(req as express.Request & { principal?: Principal }).principal = platformP
    ;(req as express.Request & { audit?: AuditLogWriter }).audit =
      audit as unknown as AuditLogWriter
    next()
  }) as RequestHandler)
  app.use(r)
  return { app, auditLog }
}

describe('auth domain HTTP handlers', () => {
  beforeEach(() => {
    encryptField.mockClear()
    verifyTxt.mockClear()
  })

  it('POST create OIDC encrypts the client secret, unverified, verification_record', async () => {
    const { domains, dataSource } = makeStore()
    const o = new Org()
    o.slug = 'acme'
    o.name = 'Acme'
    o.type = 1
    o.isHipaaCe = false
    o.deactivatedAt = null
    await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app, auditLog } = makeApp(dataSource, sync)
    const res = await request(app)
      .post('/orgs/acme/auth-domains')
      .send({
        domain: 'mail.acme.com',
        providerType: 'oidc_generic',
        providerConfig: {
          client_id: 'cid',
          client_secret: 'supersecret',
          oidc_issuer: 'https://issuer.example',
        },
      })
    expect(res.status).toBe(201)
    expect(auditLog.some((e) => (e as { action: string }).action === 'AUTH_DOMAIN_CREATED')).toBe(
      true,
    )
    expect(encryptField).toHaveBeenCalledWith(
      'supersecret',
      expect.objectContaining({ purpose: 'auth_domain.oidc_client_secret' }),
    )
    expect(res.body.syncStatus).toBe('unverified')
    expect(res.body.verificationRecord?.host).toBe('_quiver-verify.mail.acme.com')
    expect(res.body.verificationRecord?.value).toMatch(/^quiver-verify=/)
    expect(res.body.providerConfig.client_secret).toBeUndefined()
    expect(res.body.providerConfig.oidc_client_secret_secret_arn).toBeUndefined()
    expect(domains).toHaveLength(1)
    // The plaintext never lands in provider_config, and the ciphertext lives in
    // its own column so it cannot ride along in that allow-by-default bag.
    expect(domains[0]!.providerConfig).not.toHaveProperty('client_secret')
    expect(domains[0]!.oidcClientSecretCiphertext).toBe('v1:client-secret-ciphertext')
  })

  it('POST verify happy path: DNS ok then provision → active', async () => {
    const { domains, dataSource } = makeStore()
    const o = new Org()
    o.id = 1
    o.slug = 'acme'
    o.name = 'Acme'
    o.type = 1
    o.isHipaaCe = false
    o.deactivatedAt = null
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'ad1'
    ad.orgId = 1
    ad.domain = 'x.com'
    ad.providerType = 'google_workspace'
    ad.cognitoIdpName = null
    ad.providerConfig = { client_id: 'c' }
    ad.verificationToken = 'quiver-verify=TOKENTOKENTOKENTOKENTOKENTOKEN'
    ad.verifiedAt = null
    ad.syncStatus = 'unverified'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)

    verifyTxt.mockResolvedValue({ verified: true, observedRecords: [ad.verificationToken] })
    const sync = {
      provisionAfterVerify: vi.fn(async (_id, _a, _p) => {
        const row = domains.find((d) => d.id === 1)!
        row.syncStatus = 'active'
        row.cognitoIdpName = 'idp-1'
        return row
      }),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/auth-domains/ad1/verify').send({})
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('active')
    expect(sync.provisionAfterVerify).toHaveBeenCalled()
    expect(domains[0]!.syncStatus).toBe('active')
  })

  it('POST verify DNS timeout: stays unverified and returns 400', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'adtimeout'
    ad.orgId = 1
    ad.domain = 'timeout.com'
    ad.providerType = 'cognito_native'
    ad.cognitoIdpName = null
    ad.providerConfig = {}
    ad.verificationToken = 'quiver-verify=EXPECTED'
    ad.verifiedAt = null
    ad.syncStatus = 'unverified'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    verifyTxt.mockRejectedValue(new Error('DNS resolution timed out'))
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/auth-domains/adtimeout/verify').send({})
    expect(res.status).toBe(400)
    expect(domains[0]!.syncStatus).toBe('unverified')
  })

  it('POST verify TXT mismatch: unverified + DOMAIN_VERIFY_FAILED audit', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'ad2'
    ad.orgId = 1
    ad.domain = 'y.com'
    ad.providerType = 'cognito_native'
    ad.cognitoIdpName = null
    ad.providerConfig = {}
    ad.verificationToken = 'quiver-verify=EXPECTED'
    ad.verifiedAt = null
    ad.syncStatus = 'unverified'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    verifyTxt.mockResolvedValue({ verified: false, observedRecords: ['wrong'] })
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app, auditLog } = makeApp(dataSource, sync)
    const res = await request(app).post('/auth-domains/ad2/verify').send({})
    expect(res.status).toBe(400)
    expect(domains[0]!.syncStatus).toBe('unverified')
    expect(auditLog.some((e) => (e as { action: string }).action === 'DOMAIN_VERIFY_FAILED')).toBe(
      true,
    )
  })

  it('POST verify after DNS: Cognito provision failure → 502, stays verified', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'ad3'
    ad.orgId = 1
    ad.domain = 'z.com'
    ad.providerType = 'oidc_generic'
    ad.cognitoIdpName = null
    ad.providerConfig = { client_id: 'c' }
    ad.verificationToken = 'quiver-verify=ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ'
    ad.verifiedAt = null
    ad.syncStatus = 'unverified'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    verifyTxt.mockResolvedValue({ verified: true, observedRecords: [] })
    const sync = {
      provisionAfterVerify: vi.fn(async () => {
        const row = domains.find((d) => d.id === 1)!
        row.syncStatus = 'verified'
        row.verifiedAt = new Date()
        return row
      }),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/auth-domains/ad3/verify').send({})
    expect(res.status).toBe(502)
    expect(res.body.status).toBe('verified_pending_provision')
    expect(domains[0]!.verifiedAt).not.toBeNull()
    expect(domains[0]!.syncStatus).toBe('verified')
  })

  it('PATCH rolls back provider_config when Cognito update throws', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'ad4'
    ad.orgId = 1
    ad.domain = 'p.com'
    ad.providerType = 'google_workspace'
    ad.cognitoIdpName = 'idp-x'
    ad.providerConfig = { client_id: 'old' }
    ad.verificationToken = null
    ad.verifiedAt = new Date()
    ad.syncStatus = 'active'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn().mockRejectedValue(new Error('cognito down')),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app)
      .patch('/auth-domains/ad4')
      .send({ providerConfig: { client_id: 'new', oidc_issuer: 'https://accounts.google.com' } })
    expect(res.status).toBe(502)
    expect(domains[0]!.providerConfig.client_id).toBe('old')
  })

  it('DELETE rolls back when Cognito delete throws', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'ad5'
    ad.orgId = 1
    ad.domain = 'd.com'
    ad.providerType = 'google_workspace'
    ad.cognitoIdpName = 'idp-y'
    ad.providerConfig = { client_id: 'c' }
    ad.verificationToken = null
    ad.verifiedAt = new Date()
    ad.syncStatus = 'active'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn().mockRejectedValue(new Error('no')),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).delete('/auth-domains/ad5')
    expect(res.status).toBe(502)
    expect(domains[0]!.deactivatedAt).toBeNull()
    expect(domains[0]!.syncStatus).toBe('active')
  })

  it('PATCH success writes AUTH_DOMAIN_UPDATED audit', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'adpatchok'
    ad.orgId = 1
    ad.domain = 'ok.com'
    ad.providerType = 'google_workspace'
    ad.cognitoIdpName = 'idp-ok'
    ad.providerConfig = { client_id: 'old' }
    ad.verificationToken = null
    ad.verifiedAt = new Date()
    ad.syncStatus = 'active'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn().mockResolvedValue(undefined),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app, auditLog } = makeApp(dataSource, sync)
    const res = await request(app)
      .patch('/auth-domains/adpatchok')
      .send({ providerConfig: { client_id: 'new', oidc_issuer: 'https://accounts.google.com' } })
    expect(res.status).toBe(200)
    expect(auditLog.some((e) => (e as { action: string }).action === 'AUTH_DOMAIN_UPDATED')).toBe(
      true,
    )
  })

  it('DELETE cognito_native soft-delete writes AUTH_DOMAIN_DELETED audit', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'adnativedel'
    ad.orgId = 1
    ad.domain = 'native.com'
    ad.providerType = 'cognito_native'
    ad.cognitoIdpName = null
    ad.providerConfig = {}
    ad.verificationToken = null
    ad.verifiedAt = new Date()
    ad.syncStatus = 'active'
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app, auditLog } = makeApp(dataSource, sync)
    const res = await request(app).delete('/auth-domains/adnativedel')
    expect(res.status).toBe(204)
    expect(auditLog.some((e) => (e as { action: string }).action === 'AUTH_DOMAIN_DELETED')).toBe(
      true,
    )
  })

  it('POST reconcile repairs app client attachments then returns drift', async () => {
    const { dataSource } = makeStore()
    const drift = [
      {
        authDomainId: 9,
        slug: 'x',
        syncStatus: 'active',
        cognitoIdpName: 'm',
        issue: 'cognito_idp_missing',
      },
    ]
    const repairAppClientIdpAttachments = vi.fn().mockResolvedValue({
      repaired: [{ slug: 'y', cognitoIdpName: 'idp-y' }],
      errors: [],
    })
    const listDrift = vi.fn().mockResolvedValue(drift)
    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift,
      repairAppClientIdpAttachments,
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/internal/auth-domains/reconcile').send({})
    expect(res.status).toBe(200)
    expect(repairAppClientIdpAttachments).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'reconcile', principal: platformP }),
    )
    expect(listDrift).toHaveBeenCalled()
    expect(res.body.repaired).toEqual([{ slug: 'y', cognitoIdpName: 'idp-y' }])
    expect(res.body.errors).toEqual([])
    expect(res.body.drift).toEqual(drift)
  })

  // ---------------------------------------------------------------------------
  // allowJitProvisioning tests
  // ---------------------------------------------------------------------------

  it('POST create persists allowJitProvisioning=true when set', async () => {
    const { domains, dataSource } = makeStore()
    const o = new Org()
    o.slug = 'jitcorp'
    o.name = 'JIT Corp'
    o.type = 1
    o.isHipaaCe = false
    o.deactivatedAt = null
    await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app)
      .post('/orgs/jitcorp/auth-domains')
      .send({
        domain: 'jitcorp.com',
        providerType: 'google_workspace',
        providerConfig: {
          client_id: 'cid',
          client_secret: 'sec',
          oidc_issuer: 'https://accounts.google.com',
        },
        allowJitProvisioning: true,
      })
    expect(res.status).toBe(201)
    expect(res.body.allowJitProvisioning).toBe(true)
    expect(domains[0]!.allowJitProvisioning).toBe(true)
  })

  it('POST create defaults allowJitProvisioning=false when not provided', async () => {
    const { domains, dataSource } = makeStore()
    const o = new Org()
    o.slug = 'nojit'
    o.name = 'No JIT'
    o.type = 1
    o.isHipaaCe = false
    o.deactivatedAt = null
    await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/orgs/nojit/auth-domains').send({
      domain: 'nojit.com',
      providerType: 'cognito_native',
      providerConfig: {},
    })
    expect(res.status).toBe(201)
    expect(res.body.allowJitProvisioning).toBe(false)
    expect(domains[0]!.allowJitProvisioning).toBe(false)
    expect(res.body.emailOtpLoginEnabled).toBe(false)
    expect(domains[0]!.emailOtpLoginEnabled).toBe(false)
  })

  it('POST create persists emailOtpLoginEnabled for cognito_native', async () => {
    const { domains, dataSource } = makeStore()
    const o = new Org()
    o.slug = 'otporg'
    o.name = 'OTP Org'
    o.type = 1
    o.isHipaaCe = false
    o.deactivatedAt = null
    await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/orgs/otporg/auth-domains').send({
      domain: 'otp-native.com',
      providerType: 'cognito_native',
      providerConfig: {},
      emailOtpLoginEnabled: true,
    })
    expect(res.status).toBe(201)
    expect(res.body.emailOtpLoginEnabled).toBe(true)
    expect(domains[0]!.emailOtpLoginEnabled).toBe(true)
  })

  it('POST create returns 400 when allowJitProvisioning=true on cognito_native', async () => {
    const { dataSource } = makeStore()
    const o = new Org()
    o.slug = 'nativeorg'
    o.name = 'Native Org'
    o.type = 1
    o.isHipaaCe = false
    o.deactivatedAt = null
    await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).post('/orgs/nativeorg/auth-domains').send({
      domain: 'native.com',
      providerType: 'cognito_native',
      providerConfig: {},
      allowJitProvisioning: true,
    })
    expect(res.status).toBe(400)
  })

  it('PATCH updates allowJitProvisioning and includes it in audit details', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'adpatchjit'
    ad.orgId = 1
    ad.domain = 'patchjit.com'
    ad.providerType = 'google_workspace'
    ad.cognitoIdpName = 'idp-adpatchjit'
    ad.providerConfig = { client_id: 'cid', oidc_client_secret_secret_arn: 'arn:x' }
    ad.verificationToken = null
    ad.verifiedAt = new Date()
    ad.syncStatus = 'active'
    ad.allowJitProvisioning = false
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn().mockResolvedValue(undefined),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app, auditLog } = makeApp(dataSource, sync)
    const res = await request(app)
      .patch('/auth-domains/adpatchjit')
      .send({
        providerConfig: { client_id: 'cid', oidc_client_secret_secret_arn: 'arn:x' },
        allowJitProvisioning: true,
      })
    expect(res.status).toBe(200)
    expect(res.body.allowJitProvisioning).toBe(true)
    expect(domains[0]!.allowJitProvisioning).toBe(true)
    const updated = (auditLog as Array<{ action: string; details: Record<string, unknown> }>).find(
      (e) => e.action === 'AUTH_DOMAIN_UPDATED',
    )
    expect(updated?.details.changed).toContain('allowJitProvisioning')
  })

  it('allowJitProvisioning is included in GET response', async () => {
    const { domains, dataSource } = makeStore()
    const ad = new AuthDomain()
    ad.id = 1
    ad.slug = 'adgetjit'
    ad.orgId = 1
    ad.domain = 'getjit.com'
    ad.providerType = 'google_workspace'
    ad.cognitoIdpName = null
    ad.providerConfig = {}
    ad.verificationToken = null
    ad.verifiedAt = null
    ad.syncStatus = 'unverified'
    ad.allowJitProvisioning = true
    ad.deactivatedAt = null
    ad.createdAt = new Date()
    ad.updatedAt = new Date()
    domains.push(ad)

    const sync = {
      provisionAfterVerify: vi.fn(),
      updateCognitoIdp: vi.fn(),
      deleteCognitoIdp: vi.fn(),
      listDrift: vi.fn().mockResolvedValue([]),
    }
    const { app } = makeApp(dataSource, sync)
    const res = await request(app).get('/auth-domains/adgetjit')
    expect(res.status).toBe(200)
    expect(res.body.allowJitProvisioning).toBe(true)
  })

  it('POST create *.example.com in test env → active impersonation-only', async () => {
    const prev = process.env.QUIVER_ENV
    process.env.QUIVER_ENV = 'test'
    try {
      const { domains, dataSource } = makeStore()
      const o = new Org()
      o.slug = 'acme'
      o.name = 'Acme'
      o.type = 1
      o.isHipaaCe = false
      o.deactivatedAt = null
      await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

      const sync = {
        provisionAfterVerify: vi.fn(),
        updateCognitoIdp: vi.fn(),
        deleteCognitoIdp: vi.fn(),
        listDrift: vi.fn().mockResolvedValue([]),
      }
      const { app } = makeApp(dataSource, sync)
      const res = await request(app).post('/orgs/acme/auth-domains').send({
        domain: 'clinic.example.com',
        providerType: 'cognito_native',
        providerConfig: {},
      })
      expect(res.status).toBe(201)
      expect(res.body.syncStatus).toBe('active')
      expect(res.body.impersonationOnly).toBe(true)
      expect(res.body.verificationRecord).toBeNull()
      expect(encryptField).not.toHaveBeenCalled()
      expect(domains[0]!.syncStatus).toBe('active')
      expect(domains[0]!.verificationToken).toBeNull()
    } finally {
      if (prev === undefined) {
        delete process.env.QUIVER_ENV
      } else {
        process.env.QUIVER_ENV = prev
      }
    }
  })

  it('POST create *.example.com in prod → 400', async () => {
    const prev = process.env.QUIVER_ENV
    process.env.QUIVER_ENV = 'prod'
    try {
      const { dataSource } = makeStore()
      const o = new Org()
      o.slug = 'acme'
      o.name = 'Acme'
      o.type = 1
      o.isHipaaCe = false
      o.deactivatedAt = null
      await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

      const sync = {
        provisionAfterVerify: vi.fn(),
        updateCognitoIdp: vi.fn(),
        deleteCognitoIdp: vi.fn(),
        listDrift: vi.fn().mockResolvedValue([]),
      }
      const { app } = makeApp(dataSource, sync)
      const res = await request(app).post('/orgs/acme/auth-domains').send({
        domain: 'clinic.example.com',
        providerType: 'cognito_native',
        providerConfig: {},
      })
      expect(res.status).toBe(400)
    } finally {
      if (prev === undefined) {
        delete process.env.QUIVER_ENV
      } else {
        process.env.QUIVER_ENV = prev
      }
    }
  })

  it('POST create OIDC on *.example.com in test → 400', async () => {
    const prev = process.env.QUIVER_ENV
    process.env.QUIVER_ENV = 'test'
    try {
      const { dataSource } = makeStore()
      const o = new Org()
      o.slug = 'acme'
      o.name = 'Acme'
      o.type = 1
      o.isHipaaCe = false
      o.deactivatedAt = null
      await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

      const sync = {
        provisionAfterVerify: vi.fn(),
        updateCognitoIdp: vi.fn(),
        deleteCognitoIdp: vi.fn(),
        listDrift: vi.fn().mockResolvedValue([]),
      }
      const { app } = makeApp(dataSource, sync)
      const res = await request(app)
        .post('/orgs/acme/auth-domains')
        .send({
          domain: 'clinic.example.com',
          providerType: 'oidc_generic',
          providerConfig: {
            client_id: 'cid',
            client_secret: 'secret',
            oidc_issuer: 'https://issuer.example',
          },
        })
      expect(res.status).toBe(400)
      expect(encryptField).not.toHaveBeenCalled()
    } finally {
      if (prev === undefined) {
        delete process.env.QUIVER_ENV
      } else {
        process.env.QUIVER_ENV = prev
      }
    }
  })

  // The DTO is a whitelist, so this fails the moment someone spreads the entity
  // into a response — the mistake that would ship the client secret to the
  // operator UI (ADR-0005 rule 4).
  describe('response DTO carries no secret material', () => {
    async function seeded() {
      const { domains, dataSource } = makeStore()
      const o = new Org()
      o.id = 1
      o.slug = 'acme'
      o.name = 'Acme'
      o.type = 1
      o.isHipaaCe = false
      o.deactivatedAt = null
      await (dataSource.getRepository(Org) as { save: (x: Org) => Promise<Org> }).save(o)

      const ad = new AuthDomain()
      ad.id = 1
      ad.slug = 'authdomainslug1234567890'
      ad.orgId = 1
      ad.domain = 'mail.acme.com'
      ad.providerType = 'oidc_generic'
      ad.cognitoIdpName = 'idp-acme'
      // A row that still carries the pre-migration pointer alongside the new
      // column, which is exactly the state the backfill leaves behind.
      ad.providerConfig = {
        client_id: 'cid',
        oidc_issuer: 'https://issuer.example',
        oidc_client_secret_secret_arn: 'arn:aws:secretsmanager:us-east-2:1:secret:legacy',
      }
      ad.oidcClientSecretCiphertext = 'v1:should-never-be-serialized'
      ad.verificationToken = null
      ad.verifiedAt = new Date('2026-01-01T00:00:00.000Z')
      ad.syncStatus = 'active'
      ad.allowJitProvisioning = false
      ad.emailOtpLoginEnabled = false
      ad.deactivatedAt = null
      ad.createdAt = new Date('2026-01-01T00:00:00.000Z')
      ad.updatedAt = new Date('2026-01-01T00:00:00.000Z')
      domains.push(ad)

      const sync = {
        provisionAfterVerify: vi.fn(),
        updateCognitoIdp: vi.fn(),
        deleteCognitoIdp: vi.fn(),
        listDrift: vi.fn().mockResolvedValue([]),
      }
      return makeApp(dataSource, sync)
    }

    function expectNoSecrets(body: Record<string, unknown>): void {
      expect(body).not.toHaveProperty('oidcClientSecretCiphertext')
      expect(body).not.toHaveProperty('oidc_client_secret_ciphertext')
      const config = body.providerConfig as Record<string, unknown>
      expect(config).not.toHaveProperty('client_secret')
      expect(config).not.toHaveProperty('oidc_client_secret_secret_arn')
      expect(JSON.stringify(body)).not.toContain('should-never-be-serialized')
      expect(JSON.stringify(body)).not.toContain('arn:aws:secretsmanager')
    }

    it('GET /auth-domains/:slug omits ciphertext and legacy ARN', async () => {
      const { app } = await seeded()
      const res = await request(app).get('/auth-domains/authdomainslug1234567890')
      expect(res.status).toBe(200)
      expect(res.body.providerConfig.client_id).toBe('cid')
      expectNoSecrets(res.body as Record<string, unknown>)
    })

    it('GET /orgs/:orgSlug/auth-domains omits ciphertext and legacy ARN', async () => {
      const { app } = await seeded()
      const res = await request(app).get('/orgs/acme/auth-domains')
      expect(res.status).toBe(200)
      expect(res.body).toHaveLength(1)
      expectNoSecrets(res.body[0] as Record<string, unknown>)
    })
  })
})
