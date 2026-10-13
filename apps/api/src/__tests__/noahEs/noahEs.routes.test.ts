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

function dataSource(opts: { orgType: number }): DataSource {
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
  it('lets an operator open the connection with no feature grant', async () => {
    const ds = dataSource({ orgType: AUD })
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
    expect(operator.status).toBe(200)
    expect(operator.body.operatorStatus).toBe('not_started')
    expect(anonymous.status).not.toBe(200)
  })

  it('denies a non-operator, rejects a non-practice, and hides PHI when canAccessPhi is false', async () => {
    const ds = dataSource({ orgType: AUD })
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
    const network = dataSource({ orgType: NETWORK })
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
    const postDenied = await request(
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
    )
      .post('/api/orgs/acme/noah-es-connection/app-connection')
      .send({ tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' })
    expect(postDenied.status).toBe(403)
    const postNoPhi = await request(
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
    )
      .post('/api/orgs/acme/noah-es-connection/app-connection')
      .send({ tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' })
    expect(postNoPhi.status).toBe(403)
    expect(JSON.stringify(postNoPhi.body)).not.toMatch(/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/)
    const postNetwork = await request(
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
    )
      .post('/api/orgs/acme/noah-es-connection/app-connection')
      .send({ tenantId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' })
    expect(postNetwork.status).toBe(422)
    const updateDenied = await request(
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
    ).post('/api/orgs/acme/noah-es-connection/app-connection-update')
    expect(updateDenied.status).toBe(403)
    const updateNoPhi = await request(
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
    ).post('/api/orgs/acme/noah-es-connection/app-connection-update')
    expect(updateNoPhi.status).toBe(403)
    expect(JSON.stringify(updateNoPhi.body)).not.toMatch(/tenantId|grantSummary/)
  })

  it('denies harvest to a non-operator, a network, and a practice that is not connected', async () => {
    const ds = dataSource({ orgType: AUD })
    const operator = testPrincipal({
      userId: 1,
      orgId: 9,
      isAdmin: true,
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      canAccessPhi: true,
    })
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
    ).post('/api/orgs/acme/noah-es-connection/harvest')
    expect(nonOperator.status).toBe(403)
    const noPhi = await request(
      appFor(
        ds,
        testPrincipal({
          ...operator,
          canAccessPhi: false,
        }),
      ),
    ).post('/api/orgs/acme/noah-es-connection/harvest')
    expect(noPhi.status).toBe(403)
    const network = await request(appFor(dataSource({ orgType: NETWORK }), operator)).post(
      '/api/orgs/acme/noah-es-connection/harvest',
    )
    expect(network.status).toBe(422)
    const notConnected = await request(appFor(ds, operator)).post(
      '/api/orgs/acme/noah-es-connection/harvest',
    )
    expect(notConnected.status).toBe(409)
    expect(JSON.stringify(notConnected.body)).not.toMatch(/patientId|ssnumber/i)
  })

  it('denies webhook history without an operator or PHI access, and audits an empty read', async () => {
    const ds = dataSource({ orgType: AUD })
    const operator = testPrincipal({
      userId: 1,
      orgId: 9,
      isAdmin: true,
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      canAccessPhi: true,
    })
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
    ).get('/api/orgs/acme/noah-es-connection/activity')
    expect(nonOperator.status).toBe(403)
    const noPhi = await request(appFor(ds, { ...operator, canAccessPhi: false })).get(
      '/api/orgs/acme/noah-es-connection/activity',
    )
    expect(noPhi.status).toBe(403)
    expect(JSON.stringify(noPhi.body)).not.toMatch(/patient|resource_id|href/)
    const network = await request(appFor(dataSource({ orgType: NETWORK }), operator)).get(
      '/api/orgs/acme/noah-es-connection/activity',
    )
    expect(network.status).toBe(422)
    const audit = vi.fn().mockResolvedValue(undefined)
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = operator
      req.audit = { log: audit } as never
      next()
    })
    app.use('/api/orgs', createOrgsRouter(mount(ds)))
    const ok = await request(app).get('/api/orgs/acme/noah-es-connection/activity')
    expect(ok.status).toBe(200)
    expect(ok.body.summary.patientsAdded).toBe(0)
    expect(ok.body.notices).toEqual([])
    expect(JSON.stringify(ok.body)).not.toMatch(/resource_id|href/)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'noah_es.event_activity.view',
        resourceType: 'org',
        resourceId: 2,
        details: { window: '7d' },
      }),
      operator,
    )
    const badWindow = await request(app).get(
      '/api/orgs/acme/noah-es-connection/activity?window=year',
    )
    expect(badWindow.status).toBe(400)
  })
})
