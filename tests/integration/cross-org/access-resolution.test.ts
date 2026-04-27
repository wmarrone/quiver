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

const owner = RELATIONSHIP_CONTEXT_BY_KEY.get('owner')!.code
const partner = RELATIONSHIP_CONTEXT_BY_KEY.get('partner')!.code
const vendor = RELATIONSHIP_CONTEXT_BY_KEY.get('vendor')!.code
const franchise = RELATIONSHIP_CONTEXT_BY_KEY.get('franchise')!.code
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
    const orgE = await seedOrg(AppDataSource, { name: 'Org E', type: 2 })
    const orgF = await seedOrg(AppDataSource, { name: 'Org F', type: 2 })

    await seedRelationship(AppDataSource, {
      sourceOrgId: orgA.id,
      targetOrgId: orgB.id,
      context: owner,
      isHipaaBa: false,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgA.id,
      targetOrgId: orgC.id,
      context: partner,
      isHipaaBa: false,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgA.id,
      targetOrgId: orgD.id,
      context: vendor,
      isHipaaBa: true,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgA.id,
      targetOrgId: orgE.id,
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

    const rOwner = await resolver.resolveAccess(orgA.id, orgB.id, baseOpts)
    expect(rOwner[0]?.accessLevel).toBe('full')

    const rPartner = await resolver.resolveAccess(orgA.id, orgC.id, baseOpts)
    expect(rPartner[0]?.relationshipContext).toBe(partner)
    expect(rPartner[0]?.accessLevel).toBe('read')

    const rVendorBa = await resolver.resolveAccess(orgA.id, orgD.id, baseOpts)
    expect(rVendorBa[0]?.relationshipContext).toBe(vendor)
    expect(rVendorBa[0]?.accessLevel).toBe('restricted')

    const rFranchise = await resolver.resolveAccess(orgA.id, orgE.id, baseOpts)
    expect(rFranchise[0]?.relationshipContext).toBe(franchise)
    expect(rFranchise[0]?.accessLevel).toBe('full')

    const rSupportSvc = await resolver.resolveAccess(orgA.id, orgB.id, {
      isAdmin: false,
      isPlatformAdmin: false,
    })
    expect(rSupportSvc[0]?.accessLevel).toBe('read')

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

  it('hierarchical multi-hop: admin in org A can X-Org-Context to grandchild org via owner chain', async () => {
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
      context: owner,
      isHipaaBa: false,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: orgB.id,
      targetOrgId: orgC.id,
      context: owner,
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
