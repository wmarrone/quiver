import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, NONCLINICAL_SCOPE_BY_KEY, ORG_TYPE_BY_KEY, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createEquipmentRouter } from '../../routes/equipment'
import { createLocationsRouter } from '../../routes/locations'
import { createOperatingUnitsRouter } from '../../routes/operatingUnits'
import { createUsersRouter } from '../../routes/users'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import { createVendorsRouter } from '../../routes/vendors'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code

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
  app.use('/api/locations', createLocationsRouter(AppDataSource))
  app.use('/api/operating-units', createOperatingUnitsRouter(AppDataSource))
  app.use('/api/equipment', createEquipmentRouter(AppDataSource))
  app.use('/api/vendors', createVendorsRouter(AppDataSource))
  app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
  app.use('/api/users', createUsersRouter(AppDataSource))
  return app
}

function principalFor(
  user: User,
  org: Org,
  scope: Principal['nonclinicalScope'],
): Principal {
  return testPrincipal({
    userId: user.id,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(org.type, true, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
    nonclinicalScope: scope,
  })
}

async function enableFeature(orgId: number, featureKey: string): Promise<void> {
  const ovr = new OrgFeatureGrant()
  ovr.orgId = orgId
  ovr.roleKey = 'practice_manager'
  ovr.featureKey = featureKey
  ovr.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(ovr)
}

async function makeOrg(name: string): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = practiceType
  o.isHipaaCe = true
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  await enableFeature(saved.id, 'operational.facilities.manage')
  await enableFeature(saved.id, 'operational.equipment.manage')
  await enableFeature(saved.id, 'org-admin.users.manage')
  await enableFeature(saved.id, 'org-admin.locations.manage')
  return saved
}

async function makeUser(org: Org, emailPrefix: string): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `${emailPrefix}-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = emailPrefix
  u.orgId = org.id
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function saveMembership(
  userId: number,
  orgId: number,
  nonclinicalScope: number,
): Promise<void> {
  await AppDataSource.getRepository(UserOrgMembership).save(
    AppDataSource.getRepository(UserOrgMembership).create({
      userId,
      orgId,
      isAdmin: true,
      isProvider: false,
      nonclinicalScope,
      cdrEhrUserId: null,
      deactivatedAt: null,
    }),
  )
}

describeOrSkip('operating-unit access subdivision (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('isolates Waterloo from AudHQ on IWMS and blocks grant escalation', async () => {
    const org = await makeOrg('OU Isolation Org')
    const admin = await makeUser(org, 'admin')
    await saveMembership(admin.id, org.id, practiceScope)
    principal = principalFor(admin, org, { kind: 'unrestricted' })
    const app = makeTestApp(() => principal)

    const waterlooOu = await request(app).post('/api/operating-units').send({ name: 'Waterloo' })
    const audhqOu = await request(app).post('/api/operating-units').send({ name: 'AudHQ' })
    expect(waterlooOu.status).toBe(201)
    expect(audhqOu.status).toBe(201)
    const waterlooSlug = waterlooOu.body.slug as string
    const audhqSlug = audhqOu.body.slug as string
    const waterlooOuId = waterlooOu.body.id as number

    const waterlooLoc = await request(app)
      .post('/api/locations')
      .send({ name: 'Waterloo Clinic', type: 'physical', operatingUnitSlug: waterlooSlug })
    const audhqLoc = await request(app)
      .post('/api/locations')
      .send({ name: 'AudHQ Clinic', type: 'physical', operatingUnitSlug: audhqSlug })
    expect(waterlooLoc.status).toBe(201)
    expect(audhqLoc.status).toBe(201)
    const waterlooLocSlug = waterlooLoc.body.slug as string
    const audhqLocSlug = audhqLoc.body.slug as string
    const waterlooLocId = waterlooLoc.body.id as number

    const waterlooEq = await request(app).post('/api/equipment').send({
      category: 'audiology',
      equipmentType: 'audiometer',
      make: 'Waterloo booth',
      locationSlugs: [waterlooLocSlug],
    })
    const audhqEq = await request(app).post('/api/equipment').send({
      category: 'audiology',
      equipmentType: 'audiometer',
      make: 'AudHQ booth',
      locationSlugs: [audhqLocSlug],
    })
    expect(waterlooEq.status).toBe(201)
    expect(audhqEq.status).toBe(201)

    const vendor = await request(app).post('/api/vendors').send({ name: 'Isolation Vendor' })
    expect(vendor.status).toBe(201)
    const waterlooContract = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug: vendor.body.slug,
      contractType: 'rent',
      appliesToLocationSlugs: [waterlooLocSlug],
    })
    const audhqContract = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug: vendor.body.slug,
      contractType: 'rent',
      appliesToLocationSlugs: [audhqLocSlug],
    })
    expect(waterlooContract.status).toBe(201)
    expect(audhqContract.status).toBe(201)

    const waterlooMgr = await makeUser(org, 'waterloo')
    await saveMembership(waterlooMgr.id, org.id, unitsScope)
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: waterlooMgr.id,
        orgId: org.id,
        operatingUnitId: waterlooOuId,
      }),
    )
    const audhqMgr = await makeUser(org, 'audhq')
    await saveMembership(audhqMgr.id, org.id, unitsScope)
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: audhqMgr.id,
        orgId: org.id,
        operatingUnitId: audhqOu.body.id as number,
      }),
    )
    const noneUser = await makeUser(org, 'none')
    await saveMembership(noneUser.id, org.id, 0)

    principal = principalFor(waterlooMgr, org, {
      kind: 'units',
      operatingUnitIds: [waterlooOuId],
      operatingUnitSlugs: [waterlooSlug],
      locationIds: [waterlooLocId],
    })

    const locList = await request(app).get('/api/locations')
    expect(locList.status).toBe(200)
    const locSlugs = (locList.body as { slug: string }[]).map((r) => r.slug)
    expect(locSlugs).toContain(waterlooLocSlug)
    expect(locSlugs).not.toContain(audhqLocSlug)

    expect((await request(app).get(`/api/locations/${waterlooLocSlug}`)).status).toBe(200)
    expect((await request(app).get(`/api/locations/${audhqLocSlug}`)).status).toBe(404)

    const eqList = await request(app).get('/api/equipment')
    expect(eqList.status).toBe(200)
    const eqMakes = (eqList.body as { make: string | null }[]).map((r) => r.make)
    expect(eqMakes).toContain('Waterloo booth')
    expect(eqMakes).not.toContain('AudHQ booth')

    const contractList = await request(app).get('/api/vendor-contracts')
    expect(contractList.status).toBe(200)
    const contractSlugs = (contractList.body as { slug: string }[]).map((r) => r.slug)
    expect(contractSlugs).toContain(waterlooContract.body.slug)
    expect(contractSlugs).not.toContain(audhqContract.body.slug)

    expect((await request(app).get(`/api/operating-units/${waterlooSlug}`)).status).toBe(200)
    expect((await request(app).get(`/api/operating-units/${audhqSlug}`)).status).toBe(404)

    const users = await request(app).get('/api/users')
    expect(users.status).toBe(200)
    const userEmails = (users.body as { email: string }[]).map((u) => u.email)
    expect(userEmails).toContain(waterlooMgr.email)
    expect(userEmails).toContain(admin.email)
    expect(userEmails).toContain(noneUser.email)
    expect(userEmails).not.toContain(audhqMgr.email)

    const escalatePractice = await request(app)
      .patch(`/api/users/${noneUser.slug}`)
      .send({ nonclinicalScope: 'practice' })
    expect(escalatePractice.status).toBe(403)

    const escalateAudhq = await request(app)
      .patch(`/api/users/${noneUser.slug}`)
      .send({ nonclinicalScope: 'units', operatingUnitSlugs: [audhqSlug] })
    expect(escalateAudhq.status).toBe(403)

    const deactivatePracticeWide = await request(app).delete(`/api/users/${admin.slug}`)
    expect(deactivatePracticeWide.status).toBe(403)
  })
})
