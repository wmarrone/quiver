import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { createOrgsRouter } from '../../routes/orgs'
import type { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import type { SecretsLoader } from '../../services/secrets/SecretsLoader'
import { testPrincipal } from '../testPrincipal'

const AUD = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code

function dataSource(opts: { grant: boolean; orgType: number }): DataSource {
  const repo = (name: string) => ({
    findOne: async (query?: { where?: Record<string, unknown> }) => {
      const where = query?.where ?? {}
      if (name === 'Org') {
        if (where.type === PLATFORM_ORG_TYPE_CODE) {
          return { id: 9, type: PLATFORM_ORG_TYPE_CODE, slug: 'platform', name: 'Platform' }
        }
        if (typeof where.slug === 'string') {
          return { id: 2, type: opts.orgType, slug: where.slug, name: 'Acme Hearing' }
        }
        return null
      }
      if (name === 'OrgFeatureGrant') {
        if (opts.grant && where.featureKey === 'integrations.noah_es' && where.enabled === true) {
          return { id: 1, enabled: true, orgId: 9 }
        }
        return null
      }
      return null
    },
    find: async () => [],
    save: async (row: unknown) => row,
  })
  return {
    getRepository: (entity: { name?: string }) => repo(entity.name ?? ''),
    transaction: async (fn: (em: unknown) => Promise<unknown>) =>
      fn({ getRepository: () => repo('') }),
  } as unknown as DataSource
}

function mount(ds: DataSource) {
  return {
    dataSource: ds,
    secrets: {
      getJson: vi.fn(),
      getSecretString: vi.fn(),
    } as unknown as SecretsLoader,
    secretsManagerClient: {} as SecretsManagerClient,
    encryptedFields: {} as never,
    cognito: {} as CognitoProvisioningService,
    platformSettings: {} as PlatformSettingsService,
  }
}

function appFor(ds: DataSource, principal?: ReturnType<typeof testPrincipal>) {
  const app = express()
  app.use(express.json())
  if (principal != null) {
    app.use((req, _res, next) => {
      req.principal = principal
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
  }
  app.use('/api/orgs', createOrgsRouter(mount(ds)))
  return app
}

describe('NOAH ES operator routes', () => {
  it('is 404 for an operator and for an anonymous client when the flag is off', async () => {
    const ds = dataSource({ grant: false, orgType: AUD })
    const operator = await request(
      appFor(
        ds,
        testPrincipal({
          userId: 1,
          orgId: 9,
          isAdmin: true,
          orgType: PLATFORM_ORG_TYPE_CODE,
          homeIsAdmin: true,
          homeOrgType: PLATFORM_ORG_TYPE_CODE,
          canAccessPhi: true,
        }),
      ),
    ).get('/api/orgs/acme/noah-es-connection')
    const anonymous = await request(appFor(ds)).get('/api/orgs/acme/noah-es-connection')
    expect(operator.status).toBe(404)
    expect(anonymous.status).toBe(404)
    expect(operator.body).toEqual(anonymous.body)
    expect(JSON.stringify(operator.body).toLowerCase()).not.toMatch(/feature|noah/)
  })

  it('denies a non-operator, rejects a non-practice, and hides PHI when canAccessPhi is false', async () => {
    const ds = dataSource({ grant: true, orgType: AUD })
    const nonOperator = await request(
      appFor(
        ds,
        testPrincipal({
          userId: 2,
          orgId: 2,
          isAdmin: false,
          orgType: AUD,
          homeIsAdmin: false,
          homeOrgType: AUD,
        }),
      ),
    ).get('/api/orgs/acme/noah-es-connection')
    expect(nonOperator.status).toBe(403)
    const noPhi = await request(
      appFor(
        ds,
        testPrincipal({
          userId: 1,
          orgId: 9,
          isAdmin: true,
          orgType: PLATFORM_ORG_TYPE_CODE,
          homeIsAdmin: true,
          homeOrgType: PLATFORM_ORG_TYPE_CODE,
          canAccessPhi: false,
        }),
      ),
    ).get('/api/orgs/acme/noah-es-connection')
    expect(noPhi.status).toBe(403)
    expect(noPhi.body.tenantId).toBeUndefined()
    expect(JSON.stringify(noPhi.body)).not.toMatch(/tenantId|grantSummary/)
    const network = dataSource({ grant: true, orgType: NETWORK })
    const wrongOrg = await request(
      appFor(
        network,
        testPrincipal({
          userId: 1,
          orgId: 9,
          isAdmin: true,
          orgType: PLATFORM_ORG_TYPE_CODE,
          homeIsAdmin: true,
          homeOrgType: PLATFORM_ORG_TYPE_CODE,
          canAccessPhi: true,
        }),
      ),
    ).get('/api/orgs/acme/noah-es-connection')
    expect(wrongOrg.status).toBe(422)
    const ok = await request(
      appFor(
        ds,
        testPrincipal({
          userId: 1,
          orgId: 9,
          isAdmin: true,
          orgType: PLATFORM_ORG_TYPE_CODE,
          homeIsAdmin: true,
          homeOrgType: PLATFORM_ORG_TYPE_CODE,
          canAccessPhi: true,
        }),
      ),
    ).get('/api/orgs/acme/noah-es-connection')
    expect(ok.status).toBe(200)
    expect(ok.body.operatorStatus).toBe('not_started')
  })
})
