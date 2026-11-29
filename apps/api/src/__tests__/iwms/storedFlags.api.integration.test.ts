import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { Vendor } from '../../entities/Vendor'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createEquipmentRouter } from '../../routes/equipment'
import { createLocationsRouter } from '../../routes/locations'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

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
  app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
  app.use('/api/equipment', createEquipmentRouter(AppDataSource))
  app.use('/api/locations', createLocationsRouter(AppDataSource))
  return app
}

function adminPrincipal(userId: number, org: Org): Principal {
  return testPrincipal({
    userId,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(org.type, org.isPracticeGroup, true, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
  })
}

async function enableFeature(orgId: number, featureKey: string): Promise<void> {
  const grant = new OrgFeatureGrant()
  grant.orgId = orgId
  grant.roleKey = 'practice_manager'
  grant.featureKey = featureKey as OrgFeatureGrant['featureKey']
  grant.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
}

async function latestAudit(action: string, resourceId: number): Promise<AuditLog | null> {
  return AppDataSource.getRepository(AuditLog).findOne({
    where: { action, resourceId },
    order: { id: 'DESC' },
  })
}

describeOrSkip('stored tinyint flags round-trip (set QUIVER_INTEGRATION_DB=1)', () => {
  let principal: Principal | undefined
  let openedConnection = false

  beforeAll(async () => {
    // The ci-pr integration runner already opens this connection in tests/integration/setup.ts.
    // Opening it again throws. A unit-config run still has to open and migrate itself.
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
      await AppDataSource.runMigrations()
      openedConnection = true
    }
  })

  afterAll(async () => {
    if (openedConnection && AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('keeps contract auto-renew across an unrelated patch and records a real change', async () => {
    const org = new Org()
    org.name = 'Flag Practice'
    org.type = practiceType
    org.isHipaaCe = true
    org.deactivatedAt = null
    const savedOrg = await AppDataSource.getRepository(Org).save(org)
    await enableFeature(savedOrg.id, 'operational.facilities.manage')

    const user = new User()
    user.slug = generateSlug()
    user.email = `flags-${generateSlug()}@example.com`
    user.firstName = 'Test'
    user.lastName = 'User'
    user.orgId = savedOrg.id
    user.isAdmin = true
    user.isProvider = false
    user.cognitoSub = null
    user.deactivatedAt = null
    user.lastLoginAt = null
    const savedUser = await AppDataSource.getRepository(User).save(user)

    const vendor = new Vendor()
    vendor.slug = generateSlug()
    vendor.orgId = savedOrg.id
    vendor.name = 'Shelf Vendor'
    vendor.deactivatedAt = null
    await AppDataSource.getRepository(Vendor).save(vendor)

    principal = adminPrincipal(savedUser.id, savedOrg)
    const app = makeTestApp(() => principal)

    const created = await request(app).post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'rent',
      autoRenew: true,
    })
    expect(created.status).toBe(201)
    const slug = created.body.slug as string
    const id = created.body.id as number

    const got = await request(app).get(`/api/vendor-contracts/${slug}`)
    expect(got.status).toBe(200)
    expect(got.body.autoRenew).toBe(true)

    const notes = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({ notes: 'Shelf note.' })
    expect(notes.status).toBe(200)
    expect(notes.body.autoRenew).toBe(true)

    const still = await request(app).get(`/api/vendor-contracts/${slug}`)
    expect(still.body.autoRenew).toBe(true)
    const notesAudit = await latestAudit('VENDOR_CONTRACT_UPDATED', id)
    expect(notesAudit?.details.changed).toContain('notes')
    expect(notesAudit?.details.changed).not.toContain('autoRenew')
    expect(notesAudit?.details.flagChanges).toBeUndefined()
    expect(JSON.stringify(notesAudit?.details)).not.toContain('Shelf note.')

    const cleared = await request(app)
      .patch(`/api/vendor-contracts/${slug}`)
      .send({ autoRenew: false })
    expect(cleared.status).toBe(200)
    const after = await request(app).get(`/api/vendor-contracts/${slug}`)
    expect(after.body.autoRenew).toBe(false)
    const changeAudit = await latestAudit('VENDOR_CONTRACT_UPDATED', id)
    expect(changeAudit?.details.flagChanges).toEqual({
      autoRenew: { from: true, to: false },
    })
    expect(JSON.stringify(changeAudit?.details)).not.toContain('Shelf note.')
    expect(changeAudit?.details).not.toHaveProperty('accountNumber')
  })

  it('keeps equipment spare across a notes patch and records a real change', async () => {
    const org = new Org()
    org.name = 'Spare Practice'
    org.type = practiceType
    org.isHipaaCe = true
    org.deactivatedAt = null
    const savedOrg = await AppDataSource.getRepository(Org).save(org)
    await enableFeature(savedOrg.id, 'operational.equipment.manage')

    const user = new User()
    user.slug = generateSlug()
    user.email = `spare-${generateSlug()}@example.com`
    user.firstName = 'Test'
    user.lastName = 'User'
    user.orgId = savedOrg.id
    user.isAdmin = true
    user.isProvider = false
    user.cognitoSub = null
    user.deactivatedAt = null
    user.lastLoginAt = null
    const savedUser = await AppDataSource.getRepository(User).save(user)

    principal = adminPrincipal(savedUser.id, savedOrg)
    const app = makeTestApp(() => principal)

    const created = await request(app).post('/api/equipment').send({
      category: 'business',
      equipmentType: 'pc',
      isSpare: true,
    })
    expect(created.status).toBe(201)
    const slug = created.body.slug as string
    const id = created.body.id as number

    const got = await request(app).get(`/api/equipment/${slug}`)
    expect(got.status).toBe(200)
    expect(got.body.isSpare).toBe(true)

    const notes = await request(app).patch(`/api/equipment/${slug}`).send({ notes: 'Bench note.' })
    expect(notes.status).toBe(200)
    const still = await request(app).get(`/api/equipment/${slug}`)
    expect(still.body.isSpare).toBe(true)
    const notesAudit = await latestAudit('EQUIPMENT_UPDATED', id)
    expect(notesAudit?.details.changed).not.toContain('isSpare')
    expect(notesAudit?.details.flagChanges).toBeUndefined()

    const cleared = await request(app).patch(`/api/equipment/${slug}`).send({ isSpare: false })
    expect(cleared.status).toBe(200)
    const after = await request(app).get(`/api/equipment/${slug}`)
    expect(after.body.isSpare).toBe(false)
    const changeAudit = await latestAudit('EQUIPMENT_UPDATED', id)
    expect(changeAudit?.details.flagChanges).toEqual({
      isSpare: { from: true, to: false },
    })
    expect(JSON.stringify(changeAudit?.details)).not.toContain('Bench note.')
  })

  it('leaves a null mortgage in place and records a mortgage change', async () => {
    const org = new Org()
    org.name = 'Mortgage Practice'
    org.type = practiceType
    org.isHipaaCe = true
    org.deactivatedAt = null
    const savedOrg = await AppDataSource.getRepository(Org).save(org)
    await enableFeature(savedOrg.id, 'org-admin.locations.manage')

    const user = new User()
    user.slug = generateSlug()
    user.email = `mort-${generateSlug()}@example.com`
    user.firstName = 'Test'
    user.lastName = 'User'
    user.orgId = savedOrg.id
    user.isAdmin = true
    user.isProvider = false
    user.cognitoSub = null
    user.deactivatedAt = null
    user.lastLoginAt = null
    const savedUser = await AppDataSource.getRepository(User).save(user)

    principal = adminPrincipal(savedUser.id, savedOrg)
    const app = makeTestApp(() => principal)

    const unknown = await request(app).post('/api/locations').send({
      name: 'Unknown mortgage',
      type: 'physical',
      tenure: 'owned',
    })
    expect(unknown.status).toBe(201)
    const unknownSlug = unknown.body.slug as string
    const unknownId = unknown.body.id as number

    const unknownGet = await request(app).get(`/api/locations/${unknownSlug}`)
    expect(unknownGet.status).toBe(200)
    expect(unknownGet.body.hasMortgage).toBeNull()

    const renamed = await request(app)
      .patch(`/api/locations/${unknownSlug}`)
      .send({ name: 'Unknown mortgage renamed' })
    expect(renamed.status).toBe(200)
    const stillUnknown = await request(app).get(`/api/locations/${unknownSlug}`)
    expect(stillUnknown.body.hasMortgage).toBeNull()
    const nameAudit = await latestAudit('LOCATION_UPDATED', unknownId)
    expect(nameAudit?.details.changed).not.toContain('hasMortgage')
    expect(nameAudit?.details.flagChanges).toBeUndefined()

    const owned = await request(app).post('/api/locations').send({
      name: 'Owned site',
      type: 'physical',
      tenure: 'owned',
      hasMortgage: true,
    })
    expect(owned.status).toBe(201)
    const ownedSlug = owned.body.slug as string
    const ownedId = owned.body.id as number
    const ownedGet = await request(app).get(`/api/locations/${ownedSlug}`)
    expect(ownedGet.body.hasMortgage).toBe(true)

    const cleared = await request(app)
      .patch(`/api/locations/${ownedSlug}`)
      .send({ hasMortgage: false })
    expect(cleared.status).toBe(200)
    const after = await request(app).get(`/api/locations/${ownedSlug}`)
    expect(after.body.hasMortgage).toBe(false)
    const changeAudit = await latestAudit('LOCATION_UPDATED', ownedId)
    expect(changeAudit?.details.flagChanges).toEqual({
      hasMortgage: { from: true, to: false },
    })
  })
})
