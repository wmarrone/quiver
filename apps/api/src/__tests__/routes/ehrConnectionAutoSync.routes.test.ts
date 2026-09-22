/**
 * Route-level: `requireOperator` must wrap PATCH auto-sync.
 * A controller-only test would still pass if the route were mounted unguarded.
 */
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createOrgsRouter } from '../../routes/orgs'
import type { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import type { SecretsLoader } from '../../services/secrets/SecretsLoader'
import { testPrincipal } from '../testPrincipal'

function thinDataSource(): DataSource {
  const repo = {
    find: async () => [],
    findOne: async () => null,
    save: async (x: unknown) => x,
    create: (x: unknown) => x,
    remove: async () => {},
    update: async () => ({ affected: 1 }),
    count: async () => 0,
    createQueryBuilder: () => {
      const qb = {
        orderBy: () => qb,
        where: () => qb,
        andWhere: () => qb,
        innerJoin: () => qb,
        innerJoinAndSelect: () => qb,
        select: () => qb,
        getMany: async () => [] as unknown[],
        getRawMany: async () => [] as unknown[],
      }
      return qb
    },
  }
  return {
    getRepository: () => repo,
    transaction: async (fn: (em: { getRepository: () => typeof repo }) => Promise<unknown>) =>
      fn({ getRepository: () => repo }),
  } as unknown as DataSource
}

function mountDeps() {
  return {
    dataSource: thinDataSource(),
    secrets: {} as SecretsLoader,
    secretsManagerClient: {} as SecretsManagerClient,
    encryptedFields: {} as never,
    cognito: {} as CognitoProvisioningService,
    platformSettings: {
      getAutoSyncIntervalMinutes: vi.fn().mockResolvedValue(240),
      getSunoClientOptions: vi.fn(),
      getEffective: vi.fn(),
      replaceAll: vi.fn(),
      clearAll: vi.fn(),
      clearCache: vi.fn(),
    } as unknown as PlatformSettingsService,
  }
}

describe('ehr-connection auto-sync route requireOperator', () => {
  it('PATCH without principal returns 401', async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/auto-sync')
      .send({ enabled: true })
      .timeout(3000)
    expect(res.status).toBe(401)
  })

  it('PATCH with non-operator principal returns 403', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/auto-sync')
      .send({ enabled: true })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('PATCH with operator reaches the handler (not 401/403)', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/auto-sync')
      .send({ enabled: true })
      .timeout(3000)
    // Org missing on thin DS → 404 from controller (proves operator gate passed).
    expect(res.status).toBe(404)
  })
})

describe('ehr-connection full-resync route requireOperator', () => {
  it('PATCH without principal returns 401', async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/full-resync')
      .send({ pendingFullResync: true })
      .timeout(3000)
    expect(res.status).toBe(401)
  })

  it('PATCH with non-operator principal returns 403', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/full-resync')
      .send({ pendingFullResync: true })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('PATCH with operator reaches the handler (not 401/403)', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/full-resync')
      .send({ pendingFullResync: true })
      .timeout(3000)
    expect(res.status).toBe(404)
  })
})

describe('ehr-connection GET requireOperator (pipeline nested)', () => {
  it('GET without principal returns 401', async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app).get('/api/orgs/acme/ehr-connection').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('GET with non-operator principal returns 403', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app).get('/api/orgs/acme/ehr-connection').timeout(3000)
    expect(res.status).toBe(403)
  })
})

describe('ehr-connection pending-file-import route requireOperator', () => {
  it('PATCH without principal returns 401', async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/pending-file-import')
      .send({ pendingFileImport: true })
      .timeout(3000)
    expect(res.status).toBe(401)
  })

  it('PATCH with non-operator principal returns 403', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/pending-file-import')
      .send({ pendingFileImport: true })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('PATCH with operator reaches the handler (not 401/403)', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .patch('/api/orgs/acme/ehr-connection/pending-file-import')
      .send({ pendingFileImport: true })
      .timeout(3000)
    expect(res.status).toBe(404)
  })
})

describe('ehr-connection inbound-files route requireOperator', () => {
  it('GET without principal returns 401', async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app).get('/api/orgs/acme/ehr-connection/inbound-files').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('GET with non-operator principal returns 403', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app).get('/api/orgs/acme/ehr-connection/inbound-files').timeout(3000)
    expect(res.status).toBe(403)
  })

  it('GET with operator reaches the handler (not 401/403)', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app).get('/api/orgs/acme/ehr-connection/inbound-files').timeout(3000)
    expect(res.status).toBe(404)
  })
})

describe('ehr-connection hydrate-metadata route requireOperator', () => {
  it('POST without principal returns 401', async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .post('/api/orgs/acme/ehr-connection/hydrate-metadata')
      .timeout(3000)
    expect(res.status).toBe(401)
  })

  it('POST with non-operator principal returns 403', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .post('/api/orgs/acme/ehr-connection/hydrate-metadata')
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('POST with operator reaches the handler (not 401/403)', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mountDeps()))
    const res = await request(app)
      .post('/api/orgs/acme/ehr-connection/hydrate-metadata')
      .timeout(3000)
    expect(res.status).toBe(404)
  })
})
