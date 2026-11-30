import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import type { Principal } from '../../types/principal'
import {
  adminPrincipal,
  closeIntegrationDb,
  investorType,
  linkEdge,
  linkPortfolio,
  makeOrg,
  makeTestApp,
  makeUser,
  makeVendor,
  networkType,
  openIntegrationDb,
  orgPrincipal,
  practiceType,
  stakeholder,
  supportService,
  supportType,
} from './opsScopeFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

describeOrSkip('ops portfolio scoping API (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined
  let openedConnection = false

  beforeAll(async () => {
    openedConnection = await openIntegrationDb()
  })

  afterAll(async () => {
    await closeIntegrationDb(openedConnection)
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

  it('lists Support Service coverage practices under a client Network', async () => {
    const ss = await makeOrg('Ops SS Facilities', supportType)
    const network = await makeOrg('Ops SS Client Network', networkType)
    const practiceA = await makeOrg('Ops SS Practice A', practiceType)
    const practiceB = await makeOrg('Ops SS Practice B', practiceType)
    await linkEdge(ss, network, supportService)
    await linkPortfolio(network, practiceA)
    await linkPortfolio(network, practiceB)

    const ssUser = await makeUser(ss)
    principal = adminPrincipal(ssUser.id, ss)
    const app = makeTestApp(() => principal)

    const practicesRes = await request(app).get('/api/ops-scope/practices')
    expect(practicesRes.status).toBe(200)
    expect(practicesRes.body.canOwnNetworkScope).toBe(true)
    expect(practicesRes.body.operationalScopeOrgCount).toBe(2)
    expect(practicesRes.body.practices.map((p: { orgSlug: string }) => p.orgSlug).sort()).toEqual(
      [practiceA.slug, practiceB.slug].sort(),
    )
  })

  it('allows a Support Service non-admin to create a practice-owned contract', async () => {
    const ss = await makeOrg('Ops SS Nonadmin', supportType)
    const network = await makeOrg('Ops SS Nonadmin Net', networkType)
    const practice = await makeOrg('Ops SS Nonadmin Practice', practiceType)
    await linkEdge(ss, network, supportService)
    await linkPortfolio(network, practice)

    const ssUser = await makeUser(ss, false)
    principal = orgPrincipal(ssUser.id, ss, false)
    const app = makeTestApp(() => principal)
    const vendor = await makeVendor(practice, 'SS Nonadmin Vendor')

    const res = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      ownerPracticeSlug: practice.slug,
      vendorSlug: vendor.slug,
      contractType: 'rent',
    })
    expect(res.status).toBe(201)
    expect(res.body.ownerOrgSlug).toBe(practice.slug)
    expect(res.body.scope).toBe('practice')
  })

  it('allows a Support Service admin with HIPAA BA to create a practice-owned contract', async () => {
    const ss = await makeOrg('Ops SS BA', supportType)
    const network = await makeOrg('Ops SS BA Net', networkType)
    const practice = await makeOrg('Ops SS BA Practice', practiceType)
    await linkEdge(ss, network, supportService, true)
    await linkPortfolio(network, practice)

    const ssUser = await makeUser(ss)
    principal = adminPrincipal(ssUser.id, ss)
    const app = makeTestApp(() => principal)
    const vendor = await makeVendor(practice, 'SS BA Vendor')

    const res = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      ownerPracticeSlug: practice.slug,
      vendorSlug: vendor.slug,
      contractType: 'rent',
    })
    expect(res.status).toBe(201)
    expect(res.body.ownerOrgSlug).toBe(practice.slug)
  })

  it('allows a Support Service to create a network-scoped contract on its single coverage Network', async () => {
    const ss = await makeOrg('Ops SS NetWide', supportType)
    const network = await makeOrg('Ops SS NetWide Net', networkType)
    const practice = await makeOrg('Ops SS NetWide Practice', practiceType)
    await linkEdge(ss, network, supportService)
    await linkPortfolio(network, practice)

    const ssUser = await makeUser(ss)
    principal = adminPrincipal(ssUser.id, ss)
    const app = makeTestApp(() => principal)
    const vendor = await makeVendor(network, 'SS NetWide Vendor')

    const res = await request(app)
      .post('/api/vendor-contracts')
      .send({
        scope: 'network',
        vendorSlug: vendor.slug,
        contractType: 'rent',
        appliesToPracticeSlugs: [practice.slug],
      })
    expect(res.status).toBe(201)
    expect(res.body.scope).toBe('network')
    expect(res.body.ownerOrgSlug).toBe(network.slug)
    expect(res.body.ownerOrgSlug).not.toBe(ss.slug)
    expect(res.body.appliesToPracticeSlugs).toEqual([practice.slug])
  })

  it('rejects Support Service create for a practice outside coverage', async () => {
    const ss = await makeOrg('Ops SS Lonely', supportType)
    const practice = await makeOrg('Ops SS Unrelated Practice', practiceType)
    const ssUser = await makeUser(ss)
    principal = adminPrincipal(ssUser.id, ss)
    const app = makeTestApp(() => principal)
    const vendor = await makeVendor(practice, 'SS Lonely Vendor')

    const res = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      ownerPracticeSlug: practice.slug,
      vendorSlug: vendor.slug,
      contractType: 'rent',
    })
    expect(res.status).toBe(404)
  })

  it('keeps Investor + Stakeholder ops scope empty', async () => {
    const investor = await makeOrg('Ops SS Investor', investorType)
    const network = await makeOrg('Ops SS Investee Net', networkType)
    const practice = await makeOrg('Ops SS Investee Practice', practiceType)
    await linkEdge(investor, network, stakeholder)
    await linkPortfolio(network, practice)

    const invUser = await makeUser(investor)
    principal = adminPrincipal(invUser.id, investor)
    const app = makeTestApp(() => principal)

    const practicesRes = await request(app).get('/api/ops-scope/practices')
    expect(practicesRes.status).toBe(200)
    expect(practicesRes.body.canOwnNetworkScope).toBe(false)
    expect(practicesRes.body.operationalScopeOrgCount).toBe(0)
    expect(practicesRes.body.practices).toEqual([])
  })
})
