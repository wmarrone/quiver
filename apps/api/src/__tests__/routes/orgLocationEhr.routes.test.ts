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
        update: () => qb,
        set: () => qb,
        execute: async () => ({ affected: 0 }),
        getMany: async () => [] as unknown[],
        getRawMany: async () => [] as unknown[],
      }
      return qb
    },
  }
  return {
    getRepository: () => repo,
    manager: { getRepository: () => repo },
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

function appWithPrincipal(opts: {
  operator?: boolean
  canAccessPhi?: boolean
  isAdmin?: boolean
}) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = testPrincipal({
      userId: 2,
      orgId: 2,
      isAdmin: opts.isAdmin ?? false,
      orgType: 2,
      homeIsAdmin: opts.operator === true,
      homeOrgType: opts.operator === true ? PLATFORM_ORG_TYPE_CODE : 2,
      canAccessPhi: opts.canAccessPhi ?? true,
    })
    req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    next()
  })
  app.use('/api/orgs', createOrgsRouter(mountDeps()))
  return app
}

describe('org location EHR routes requireOperator', () => {
  it('non-operator attach is 403', async () => {
    const res = await request(appWithPrincipal({}))
      .post('/api/orgs/acme/locations/locslug12345678901234567/ehr-links')
      .send({ ehrId: '42' })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('non-operator set-primary is 403', async () => {
    const res = await request(appWithPrincipal({}))
      .patch(
        '/api/orgs/acme/locations/locslug12345678901234567/ehr-links/linkslug123456789012345/cdr-primary',
      )
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('non-operator merge is 403', async () => {
    const res = await request(appWithPrincipal({}))
      .post('/api/orgs/acme/locations/locslug12345678901234567/merge')
      .send({ survivorSlug: 'survslug1234567890123456' })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('feature-only location author without operator is 403 on attach', async () => {
    const res = await request(appWithPrincipal({ isAdmin: true }))
      .post('/api/orgs/acme/locations/locslug12345678901234567/ehr-links')
      .send({ ehrId: '42' })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('operator merge without PHI is 403', async () => {
    const res = await request(appWithPrincipal({ operator: true, canAccessPhi: false }))
      .post('/api/orgs/acme/locations/locslug12345678901234567/merge')
      .send({ survivorSlug: 'survslug1234567890123456' })
      .timeout(3000)
    expect(res.status).toBe(403)
  })
})
