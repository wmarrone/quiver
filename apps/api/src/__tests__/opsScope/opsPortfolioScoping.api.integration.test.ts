import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Org } from '../../entities/Org'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createOpsScopeRouter } from '../../routes/opsScope'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

function makeTestApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const p = getPrincipal()
    if (p != null) {
      ;(req as express.Request & { principal?: Principal }).principal = p
    }
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/ops-scope', createOpsScopeRouter(AppDataSource))
  app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
  return app
}

function adminPrincipal(userId: number, org: Org): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(org.type, true, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
  })
}

async function enableFacilitiesFeature(orgId: number): Promise<void> {
  const ovr = new OrgFeatureOverride()
  ovr.orgId = orgId
  ovr.roleKey = '*'
  ovr.featureKey = 'operational.facilities.manage'
  ovr.enabled = true
  await AppDataSource.getRepository(OrgFeatureOverride).save(ovr)
}

async function makeOrg(name: string, type: number): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = type === practiceType
  o.isPracticeGroup = false
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  await enableFacilitiesFeature(saved.id)
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `ops-scope-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function linkPortfolio(network: Org, practice: Org): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = network.id
  rel.targetOrgId = practice.id
  rel.context = portfolio
  rel.isHipaaBa = false
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

describeOrSkip('ops portfolio scoping API (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined

  beforeAll(async () => {
    await AppDataSource.initialize()
    await AppDataSource.runMigrations()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('lists portfolio practices and aggregates contracts across practices', async () => {
    const network = await makeOrg('Ops Scope Network', networkType)
    const practiceA = await makeOrg('Ops Scope Practice A', practiceType)
    const practiceB = await makeOrg('Ops Scope Practice B', practiceType)
    await linkPortfolio(network, practiceA)
    await linkPortfolio(network, practiceB)

    const networkUser = await makeUser(network)
    principal = adminPrincipal(networkUser.id, network)
    const app = makeTestApp(() => principal)

    const practicesRes = await request(app).get('/api/ops-scope/practices')
    expect(practicesRes.status).toBe(200)
    expect(practicesRes.body.canOwnNetworkScope).toBe(true)
    expect(practicesRes.body.operationalScopeOrgCount).toBe(2)
    expect(practicesRes.body.practices.map((p: { orgSlug: string }) => p.orgSlug).sort()).toEqual(
      [practiceA.slug, practiceB.slug].sort(),
    )

    const vendor = new Vendor()
    vendor.slug = generateSlug()
    vendor.orgId = network.id
    vendor.name = 'Portfolio Vendor'
    vendor.deactivatedAt = null
    await AppDataSource.getRepository(Vendor).save(vendor)

    // Practice-owned contract under A
    const contractA = new VendorContract()
    contractA.slug = generateSlug()
    contractA.orgId = practiceA.id
    contractA.scope = 2 // practice
    contractA.locationId = null
    contractA.vendorId = vendor.id
    contractA.contractType = 1
    contractA.autoRenew = false
    contractA.deactivatedAt = null
    await AppDataSource.getRepository(VendorContract).save(contractA)

    // Network-scoped create
    const createNet = await request(app)
      .post('/api/vendor-contracts')
      .send({
        scope: 'network',
        vendorSlug: vendor.slug,
        contractType: 'rent',
        appliesToPracticeSlugs: [practiceA.slug],
      })
    expect(createNet.status).toBe(201)
    expect(createNet.body.scope).toBe('network')
    expect(createNet.body.ownerOrgSlug).toBe(network.slug)
    expect(createNet.body.appliesToPracticeSlugs).toEqual([practiceA.slug])

    const list = await request(app).get('/api/vendor-contracts')
    expect(list.status).toBe(200)
    const slugs = (list.body as { slug: string }[]).map((r) => r.slug)
    expect(slugs).toContain(contractA.slug)
    expect(slugs).toContain(createNet.body.slug)
  })

  it('rejects cross-org practice create without full access (read-only stakeholder-like path)', async () => {
    // Network admin has full via portfolio — create a second network with NO edge to the practice.
    const lonelyNet = await makeOrg('Lonely Network', networkType)
    const practice = await makeOrg('Unrelated Practice', practiceType)
    const lonelyUser = await makeUser(lonelyNet)
    principal = adminPrincipal(lonelyUser.id, lonelyNet)
    const app = makeTestApp(() => principal)

    const vendor = new Vendor()
    vendor.slug = generateSlug()
    vendor.orgId = lonelyNet.id
    vendor.name = 'Lonely Vendor'
    vendor.deactivatedAt = null
    await AppDataSource.getRepository(Vendor).save(vendor)

    const res = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      ownerPracticeSlug: practice.slug,
      vendorSlug: vendor.slug,
      contractType: 'rent',
    })
    // Practice not in reachable scope → 404 Practice not found
    expect(res.status).toBe(404)
  })

  it('practice-tier list is unchanged (self only)', async () => {
    const practice = await makeOrg('Solo Practice Ops', practiceType)
    const user = await makeUser(practice)
    principal = adminPrincipal(user.id, practice)
    const app = makeTestApp(() => principal)

    const practicesRes = await request(app).get('/api/ops-scope/practices')
    expect(practicesRes.status).toBe(200)
    expect(practicesRes.body.canOwnNetworkScope).toBe(false)
    expect(practicesRes.body.operationalScopeOrgCount).toBe(1)
    expect(practicesRes.body.practices).toHaveLength(1)
    expect(practicesRes.body.practices[0].orgSlug).toBe(practice.slug)

    const list = await request(app).get('/api/vendor-contracts')
    expect(list.status).toBe(200)
  })
})
