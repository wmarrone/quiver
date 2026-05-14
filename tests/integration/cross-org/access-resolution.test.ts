import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CrossOrgAccessResolver } from '../../../apps/api/src/services/authz/CrossOrgAccessResolver'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'
import { describeDb } from '../setup'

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

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const franchise = RELATIONSHIP_CONTEXT_BY_KEY.get('franchise')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

describeDb('integration: cross-org access + X-Org-Context', () => {
  it('resolver + users API honor each relationship edge (and 403 for unrelated org)', async () => {
    applyIntegrationAuthEnv()
    const sys = await seedOrg(AppDataSource, { name: 'Sys', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

    const loginDomain = `${generateSlug()}.home.test`
    const homeEmail = `admin@${loginDomain}`

    const orgA = await seedOrg(AppDataSource, { name: 'Org A', type: 2 })
    const orgB = await seedOrg(AppDataSource, { name: 'Org B', type: 2 })
    const orgC = await seedOrg(AppDataSource, { name: 'Org C', type: 2 })
    const orgD = await seedOrg(AppDataSource, { name: 'Org D', type: 2 })
    const orgF = await seedOrg(AppDataSource, { name: 'Org F', type: 2 })
    const orgNetFr = await seedOrg(AppDataSource, { name: 'Franchised Net', type: 1 })
    const orgInv = await seedOrg(AppDataSource, { name: 'Investor', type: 7 })
    const orgRcm = await seedOrg(AppDataSource, { name: 'RCM', type: 5 })
    const orgFr = await seedOrg(AppDataSource, { name: 'Franchisor', type: 6 })

    await seedRelationship(AppDataSource, {
      sourceOrgId: orgA.id,
      targetOrgId: orgB.id,
      context: portfolio,
      isHipaaBa: false,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgInv.id,
      targetOrgId: orgC.id,
      context: stakeholder,
      isHipaaBa: false,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgRcm.id,
      targetOrgId: orgD.id,
      context: supportService,
      isHipaaBa: true,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgFr.id,
      targetOrgId: orgNetFr.id,
      context: franchise,
      isHipaaBa: false,
    })
    await seedUser(AppDataSource, { orgId: orgA.id, email: homeEmail, isAdmin: true })
    await seedAuthDomain(AppDataSource, {
      orgId: orgA.id,
      domain: loginDomain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const resolver = new CrossOrgAccessResolver(AppDataSource)
    const baseOpts = { isAdmin: true, isPlatformAdmin: false }

    const rPortfolio = await resolver.resolveAccess(orgA.id, orgB.id, baseOpts)
    expect(rPortfolio[0]?.accessLevel).toBe('full')
    expect(rPortfolio[0]?.canAccessPhi).toBe(true)

    const rStake = await resolver.resolveAccess(orgInv.id, orgC.id, baseOpts)
    expect(rStake[0]?.relationshipContext).toBe(stakeholder)
    expect(rStake[0]?.accessLevel).toBe('read')
    expect(rStake[0]?.canAccessPhi).toBe(false)

    const rSupportBa = await resolver.resolveAccess(orgRcm.id, orgD.id, baseOpts)
    expect(rSupportBa[0]?.relationshipContext).toBe(supportService)
    expect(rSupportBa[0]?.accessLevel).toBe('restricted')
    expect(rSupportBa[0]?.canAccessPhi).toBe(true)

    const rFranchise = await resolver.resolveAccess(orgFr.id, orgNetFr.id, baseOpts)
    expect(rFranchise[0]?.relationshipContext).toBe(franchise)
    expect(rFranchise[0]?.accessLevel).toBe('full')
    expect(rFranchise[0]?.canAccessPhi).toBe(true)

    const rPortfolioRead = await resolver.resolveAccess(orgA.id, orgB.id, {
      isAdmin: false,
      isPlatformAdmin: false,
    })
    expect(rPortfolioRead[0]?.accessLevel).toBe('read')

    const unrelated = await resolver.canAccessOrg(orgA.id, orgF.id, baseOpts)
    expect(unrelated).toBe(false)

    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email: homeEmail,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })

    await agent.get('/api/users').set('X-Org-Context', orgB.slug).expect(200)
    await agent.get('/api/users').set('X-Org-Context', orgF.slug).expect(403)
  })

  it('hierarchical multi-hop: admin in org A can X-Org-Context to grandchild org via portfolio chain', async () => {
    applyIntegrationAuthEnv()
    const sys = await seedOrg(AppDataSource, { name: 'Sys2', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

    const loginDomain = `${generateSlug()}.chain.test`
    const homeEmail = `admin@${loginDomain}`

    const orgA = await seedOrg(AppDataSource, { name: 'Chain A', type: 2 })
    const orgB = await seedOrg(AppDataSource, { name: 'Chain B', type: 2 })
    const orgC = await seedOrg(AppDataSource, { name: 'Chain C', type: 2 })

    await seedRelationship(AppDataSource, {
      sourceOrgId: orgA.id,
      targetOrgId: orgB.id,
      context: portfolio,
      isHipaaBa: false,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgB.id,
      targetOrgId: orgC.id,
      context: portfolio,
      isHipaaBa: false,
    })

    await seedUser(AppDataSource, { orgId: orgA.id, email: homeEmail, isAdmin: true })
    await seedAuthDomain(AppDataSource, {
      orgId: orgA.id,
      domain: loginDomain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const resolver = new CrossOrgAccessResolver(AppDataSource)
    const grants = await resolver.resolveAccess(orgA.id, orgC.id, {
      isAdmin: true,
      isPlatformAdmin: false,
    })
    expect(grants.length).toBe(1)
    expect(grants[0]?.accessLevel).toBe('full')
    expect(grants[0]?.canAccessPhi).toBe(true)

    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email: homeEmail,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })

    await agent.get('/api/users').set('X-Org-Context', orgC.slug).expect(200)
  })
})
