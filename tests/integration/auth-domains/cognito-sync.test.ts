import request from 'supertest'
import {
  CreateIdentityProviderCommand,
  DeleteIdentityProviderCommand,
  ListIdentityProvidersCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedOrg, seedPlatformAdminGrants, seedUser } from '../seed'
import { describeDb } from '../setup'

const verifyAuthDomainTxtRecord = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ verified: true, observedRecords: [] as string[] }),
)

vi.mock('../../../apps/api/src/services/authDomainSync/DnsVerifier', () => ({
  verifyAuthDomainTxtRecord: (
    host: string,
    token: string,
  ): Promise<{ verified: boolean; observedRecords: string[] }> =>
    verifyAuthDomainTxtRecord(host, token) as Promise<{
      verified: boolean
      observedRecords: string[]
    }>,
}))

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    exchangeAuthorizationCode,
  }
})

describeDb('integration: auth-domains Cognito sync (HTTP + SDK mock)', () => {
  it('OIDC create → verify provisions IdP; delete issues DeleteIdentityProviderCommand', async () => {
    applyIntegrationAuthEnv()
    const sys = await seedOrg(AppDataSource, { name: 'Sys org', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

    const loginDomain = `${generateSlug()}.plat.test`
    const platformEmail = `pa@${loginDomain}`
    await seedUser(AppDataSource, { orgId: sys.id, email: platformEmail, isAdmin: true })
    await seedPlatformAdminGrants(AppDataSource, sys.id, sys.type)
    await seedAuthDomain(AppDataSource, {
      orgId: sys.id,
      domain: loginDomain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const target = await seedOrg(AppDataSource, { name: 'Customer org', type: 2 })
    const adDomain = `${generateSlug()}.oidc.test`

    const { app, cognitoMock, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const agent = request.agent(app)

    await loginWithMockJwtCallback(agent, {
      app,
      email: platformEmail,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })

    const adSlug = generateSlug()
    const createRes = await agent
      .post(`/api/orgs/${target.slug}/auth-domains`)
      .send({
        domain: adDomain,
        providerType: 'oidc_generic',
        providerConfig: {
          client_id: 'oidc-client',
          client_secret: 'oidc-secret',
          oidc_issuer: 'https://issuer.example.com',
        },
        slug: adSlug,
      })
      .expect(201)

    expect(createRes.body.syncStatus).toBe('unverified')
    verifyAuthDomainTxtRecord.mockClear()

    const verifyRes = await agent.post(`/api/auth-domains/${adSlug}/verify`).expect(200)
    expect(verifyRes.body.status).toBe('active')
    expect(verifyAuthDomainTxtRecord).toHaveBeenCalled()
    const createCalls = cognitoMock.commandCalls(CreateIdentityProviderCommand)
    expect(createCalls.length).toBeGreaterThan(0)

    await agent.delete(`/api/auth-domains/${adSlug}`).expect(204)
    const delCalls = cognitoMock.commandCalls(DeleteIdentityProviderCommand)
    expect(delCalls.length).toBeGreaterThan(0)
  })

  it('reconcile reports drift when Cognito IdP list is missing an active row IdP', async () => {
    applyIntegrationAuthEnv()
    const sys = await seedOrg(AppDataSource, { name: 'Sys org 2', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

    const loginDomain = `${generateSlug()}.plat2.test`
    const platformEmail = `pb@${loginDomain}`
    await seedUser(AppDataSource, { orgId: sys.id, email: platformEmail, isAdmin: true })
    await seedPlatformAdminGrants(AppDataSource, sys.id, sys.type)
    await seedAuthDomain(AppDataSource, {
      orgId: sys.id,
      domain: loginDomain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const org = await seedOrg(AppDataSource, { name: 'Drift org', type: 2 })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain: `${generateSlug()}.drift.test`,
      providerType: 'oidc_generic',
      syncStatus: 'active',
      cognitoIdpName: 'missing-idp-name',
      providerConfig: { client_id: 'x', oidc_issuer: 'https://issuer.example.com' },
      verifiedAt: new Date(),
    })

    const { app, cognitoMock, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    cognitoMock.on(ListIdentityProvidersCommand).resolves({ Providers: [] })

    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email: platformEmail,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })

    const rec = await agent.post('/api/internal/auth-domains/reconcile').expect(200)
    expect(rec.body.drift?.length ?? 0).toBeGreaterThan(0)
    expect(rec.body.drift[0].issue).toBe('cognito_idp_missing')
  })
})
