/**
 * Regression: admin route modules must mount middleware **instances** (e.g. `requireFeature(ds, key)`),
 * not bare factory references — otherwise Express never calls `next()` and requests hang (Plan remediation P0).
 */
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { createOrgsRouter } from '../../routes/orgs'
import { createOrgRelationshipsRouter } from '../../routes/orgRelationships'
import {
  createAuthDomainsApiRouter,
  createInternalAuthDomainsRouter,
} from '../../routes/authDomains'
import { createUsersRouter } from '../../routes/users'
import { createLocationsRouter } from '../../routes/locations'
import { createContactsRouter } from '../../routes/contacts'
import { createVendorsRouter } from '../../routes/vendors'
import { createOrgProfileRouter } from '../../routes/orgProfile'
import { createEquipmentRouter } from '../../routes/equipment'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import { createOpsLicensesRouter } from '../../routes/opsLicenses'
import type { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import type { SecretsLoader } from '../../services/secrets/SecretsLoader'

function chainQueryBuilder() {
  const qb = {
    orderBy: () => qb,
    where: () => qb,
    andWhere: () => qb,
    innerJoin: () => qb,
    select: () => qb,
    getMany: async () => [] as unknown[],
    getRawMany: async () => [] as unknown[],
  }
  return qb
}

function thinDataSource(): DataSource {
  const repo = {
    find: async () => [],
    findOne: async () => null,
    save: async (x: unknown) => x,
    create: (x: unknown) => x,
    remove: async () => {},
    update: async () => ({ affected: 1 }),
    createQueryBuilder: () => chainQueryBuilder(),
  }
  return {
    getRepository: () => repo,
    transaction: async (fn: (em: { getRepository: () => typeof repo }) => Promise<unknown>) =>
      fn({ getRepository: () => repo }),
  } as unknown as DataSource
}

function mountNoPrincipal(app: ReturnType<typeof express>, path: string, router: express.Router) {
  app.use(express.json())
  app.use(path, router)
}

describe('admin route middleware is invoked (not factory reference)', () => {
  it('orgs router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/orgs', createOrgsRouter(thinDataSource()))
    const res = await request(app).get('/api/orgs').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('org-relationships router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/org-relationships', createOrgRelationshipsRouter(thinDataSource()))
    const res = await request(app).get('/api/org-relationships').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('users router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/users', createUsersRouter(thinDataSource()))
    const res = await request(app).get('/api/users').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('locations router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/locations', createLocationsRouter(thinDataSource()))
    const res = await request(app).get('/api/locations').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('contacts router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/contacts', createContactsRouter(thinDataSource()))
    const res = await request(app).get('/api/contacts').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('vendors router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/vendors', createVendorsRouter(thinDataSource()))
    const res = await request(app).get('/api/vendors').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('org-profile router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/org-profile', createOrgProfileRouter(thinDataSource()))
    const res = await request(app).get('/api/org-profile').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('equipment router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/equipment', createEquipmentRouter(thinDataSource()))
    const res = await request(app).get('/api/equipment').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('vendor-contracts router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/vendor-contracts', createVendorContractsRouter(thinDataSource()))
    const res = await request(app).get('/api/vendor-contracts').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('ops-licenses router: GET without principal returns 401 quickly', async () => {
    const app = express()
    mountNoPrincipal(app, '/api/ops-licenses', createOpsLicensesRouter(thinDataSource()))
    const res = await request(app).get('/api/ops-licenses').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('auth-domains API router: GET without principal returns 401 quickly', async () => {
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [] }),
    } as unknown as CognitoProvisioningService
    const app = express()
    mountNoPrincipal(
      app,
      '/api/auth-domains',
      createAuthDomainsApiRouter({
        dataSource: thinDataSource(),
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito,
        platformSettings: {
          getEffective: vi.fn(),
          replaceAll: vi.fn(),
          clearAll: vi.fn(),
          clearCache: vi.fn(),
          getSunoClientOptions: vi.fn(),
        } as never,
      }),
    )
    const res = await request(app).get('/api/auth-domains/any-slug').timeout(3000)
    expect(res.status).toBe(401)
    const resList = await request(app).get('/api/auth-domains').timeout(3000)
    expect(resList.status).toBe(401)
  })

  it('internal auth-domains router: POST without principal returns 401 quickly', async () => {
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [] }),
    } as unknown as CognitoProvisioningService
    const app = express()
    mountNoPrincipal(
      app,
      '/api/internal',
      createInternalAuthDomainsRouter({
        dataSource: thinDataSource(),
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito,
        platformSettings: {
          getEffective: vi.fn(),
          replaceAll: vi.fn(),
          clearAll: vi.fn(),
          clearCache: vi.fn(),
          getSunoClientOptions: vi.fn(),
        } as never,
      }),
    )
    const res = await request(app).post('/api/internal/auth-domains/reconcile').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('internal platform-settings: GET without principal returns 401 quickly', async () => {
    const cognito = {
      listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [] }),
    } as unknown as CognitoProvisioningService
    const app = express()
    mountNoPrincipal(
      app,
      '/api/internal',
      createInternalAuthDomainsRouter({
        dataSource: thinDataSource(),
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito,
        platformSettings: {
          getEffective: vi.fn(),
          replaceAll: vi.fn(),
          clearAll: vi.fn(),
          clearCache: vi.fn(),
          getSunoClientOptions: vi.fn(),
        } as never,
      }),
    )
    const res = await request(app).get('/api/internal/platform-settings').timeout(3000)
    expect(res.status).toBe(401)
  })
})
