import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  LICENSE_TYPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Contact } from '../../entities/Contact'
import { OpsLicense } from '../../entities/OpsLicense'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createContactsRouter } from '../../routes/contacts'
import { createOpsLicensesRouter } from '../../routes/opsLicenses'
import { createOpsScopeRouter } from '../../routes/opsScope'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import { createVendorsRouter } from '../../routes/vendors'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const investorType = ORG_TYPE_BY_KEY.get('investor')!.code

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
  app.use('/api/ops-licenses', createOpsLicensesRouter(AppDataSource))
  app.use('/api/vendors', createVendorsRouter(AppDataSource))
  app.use('/api/contacts', createContactsRouter(AppDataSource))
  return app
}

function orgPrincipal(userId: number, org: Org, isAdmin: boolean): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin,
    roleKeys: roleKeysForUser(org.type, org.isPracticeGroup, isAdmin, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
  })
}

function adminPrincipal(userId: number, org: Org): Principal {
  return orgPrincipal(userId, org, true)
}

async function enableFacilitiesFeature(orgId: number): Promise<void> {
  const ovr = new OrgFeatureGrant()
  ovr.orgId = orgId
  ovr.roleKey = 'practice_manager'
  ovr.featureKey = 'operational.facilities.manage'
  ovr.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(ovr)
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

async function makeUser(org: Org, isAdmin = true): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `ops-scope-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function linkEdge(
  source: Org,
  target: Org,
  context: number,
  isHipaaBa = false,
): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = isHipaaBa
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

async function linkPortfolio(network: Org, practice: Org): Promise<void> {
  await linkEdge(network, practice, portfolio)
}

async function makeVendor(org: Org, name: string): Promise<Vendor> {
  const vendor = new Vendor()
  vendor.slug = generateSlug()
  vendor.orgId = org.id
  vendor.name = name
  vendor.deactivatedAt = null
  return AppDataSource.getRepository(Vendor).save(vendor)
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

  it('names a child-owned vendor and contact on rolled-up records without widening the directories', async () => {
    const network = await makeOrg('Names Network', networkType)
    const practice = await makeOrg('Names Practice', practiceType)
    await linkPortfolio(network, practice)
    const app = makeTestApp(() => principal)

    const childVendor = await makeVendor(practice, 'Child Lease Co')
    const childContact = new Contact()
    childContact.slug = generateSlug()
    childContact.orgId = practice.id
    childContact.prefix = null
    childContact.firstName = 'Pat'
    childContact.lastName = 'Child'
    childContact.suffix = null
    childContact.title = 'Office manager'
    childContact.email = 'pat.child@example.com'
    childContact.deactivatedAt = null
    await AppDataSource.getRepository(Contact).save(childContact)

    const contract = new VendorContract()
    contract.slug = generateSlug()
    contract.orgId = practice.id
    contract.scope = 2
    contract.locationId = null
    contract.vendorId = childVendor.id
    contract.contactId = childContact.id
    contract.contractType = 1
    contract.autoRenew = false
    contract.deactivatedAt = null
    await AppDataSource.getRepository(VendorContract).save(contract)

    const license = new OpsLicense()
    license.slug = generateSlug()
    license.orgId = practice.id
    license.scope = 2
    license.locationId = null
    license.licenseType = LICENSE_TYPE_BY_KEY.get('business_operating')!.code
    license.licenseNumber = 'LIC-NAMES-1'
    license.contactId = childContact.id
    license.deactivatedAt = null
    await AppDataSource.getRepository(OpsLicense).save(license)

    principal = adminPrincipal((await makeUser(network)).id, network)

    const list = await request(app).get('/api/vendor-contracts')
    expect(list.status).toBe(200)
    const listed = (list.body as Record<string, unknown>[]).find((r) => r.slug === contract.slug)
    expect(listed).toMatchObject({
      vendorSlug: childVendor.slug,
      vendorName: 'Child Lease Co',
      contactSlug: childContact.slug,
      contactName: 'Pat Child',
      contactTitle: 'Office manager',
    })
    expect(JSON.stringify(listed)).not.toContain('pat.child@example.com')

    const got = await request(app).get(`/api/vendor-contracts/${contract.slug}`)
    expect(got.status).toBe(200)
    expect(got.body).toMatchObject({ vendorName: 'Child Lease Co', contactName: 'Pat Child' })

    const licenses = await request(app).get('/api/ops-licenses')
    expect(licenses.status).toBe(200)
    expect(
      (licenses.body as Record<string, unknown>[]).find((r) => r.slug === license.slug),
    ).toMatchObject({ contactName: 'Pat Child', contactTitle: 'Office manager' })

    const vendors = await request(app).get('/api/vendors')
    expect(vendors.status).toBe(200)
    expect((vendors.body as { slug: string }[]).map((v) => v.slug)).not.toContain(childVendor.slug)
    const contacts = await request(app).get('/api/contacts')
    expect(contacts.status).toBe(200)
    expect((contacts.body as { slug: string }[]).map((c) => c.slug)).not.toContain(
      childContact.slug,
    )
    expect((await request(app).get(`/api/vendors/${childVendor.slug}`)).status).toBe(404)
    expect((await request(app).get(`/api/contacts/${childContact.slug}`)).status).toBe(404)

    const outsider = await makeOrg('Names Outsider', networkType)
    principal = adminPrincipal((await makeUser(outsider)).id, outsider)
    const outsiderList = await request(app).get('/api/vendor-contracts')
    expect(outsiderList.status).toBe(200)
    expect(JSON.stringify(outsiderList.body)).not.toContain('Child Lease Co')
    expect((await request(app).get(`/api/vendor-contracts/${contract.slug}`)).status).toBe(404)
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
    const vendor = await makeVendor(ss, 'SS Nonadmin Vendor')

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
    const vendor = await makeVendor(ss, 'SS BA Vendor')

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
    const vendor = await makeVendor(ss, 'SS NetWide Vendor')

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
    const vendor = await makeVendor(ss, 'SS Lonely Vendor')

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
