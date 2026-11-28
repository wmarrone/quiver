import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { LocationTag } from '../../entities/LocationTag'
import { LocationTagAssignment } from '../../entities/LocationTagAssignment'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createLocationTagsRouter } from '../../routes/locationTags'
import { createLocationsRouter } from '../../routes/locations'
import { createOperatingUnitsRouter } from '../../routes/operatingUnits'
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
  app.use('/api/location-tags', createLocationTagsRouter(AppDataSource))
  app.use('/api/operating-units', createOperatingUnitsRouter(AppDataSource))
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
  const ovr = new OrgFeatureGrant()
  ovr.orgId = orgId
  ovr.roleKey = 'practice_manager'
  ovr.featureKey = featureKey
  ovr.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(ovr)
}

async function makeOrg(
  name: string,
  opts?: { enableFacilities?: boolean; enableEquipment?: boolean },
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = practiceType
  o.isHipaaCe = true
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  if (opts?.enableFacilities !== false) {
    await enableFeature(saved.id, 'operational.facilities.manage')
  }
  if (opts?.enableEquipment) {
    await enableFeature(saved.id, 'operational.equipment.manage')
  }
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `lt-${generateSlug()}@example.com`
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

describeOrSkip('location-tags API (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('CRUD location tag in own org', async () => {
    const org = await makeOrg('Tag Own Org')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const createRes = await request(app).post('/api/location-tags').send({ name: 'Ohio' })
    expect(createRes.status).toBe(201)
    expect(createRes.body.name).toBe('Ohio')
    expect(createRes.body.slug).toBeTruthy()
    expect(createRes.body.ownerOrgSlug).toBe(org.slug)
    const slug = createRes.body.slug as string

    const list = await request(app).get('/api/location-tags')
    expect(list.status).toBe(200)
    expect(list.body.some((t: { slug: string }) => t.slug === slug)).toBe(true)

    const getRes = await request(app).get(`/api/location-tags/${slug}`)
    expect(getRes.status).toBe(200)
    expect(getRes.body.name).toBe('Ohio')

    const patch = await request(app)
      .patch(`/api/location-tags/${slug}`)
      .send({ name: 'Ohio Region' })
    expect(patch.status).toBe(200)
    expect(patch.body.name).toBe('Ohio Region')

    const del = await request(app).delete(`/api/location-tags/${slug}`)
    expect(del.status).toBe(204)

    const gone = await request(app).get(`/api/location-tags/${slug}`)
    expect(gone.status).toBe(404)
  })

  it('returns 403 when operational features are not enabled for the org', async () => {
    const org = await makeOrg('Tag No Feature', { enableFacilities: false })
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app).get('/api/location-tags')
    expect(res.status).toBe(403)
  })

  it('allows equipment-only principals to list but not create location tags', async () => {
    const org = await makeOrg('Tag Equipment Only', {
      enableFacilities: false,
      enableEquipment: true,
    })
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const list = await request(app).get('/api/location-tags')
    expect(list.status).toBe(200)
    expect(Array.isArray(list.body)).toBe(true)

    const create = await request(app).post('/api/location-tags').send({ name: 'Should Fail' })
    expect(create.status).toBe(403)

    const patch = await request(app)
      .patch('/api/location-tags/nosuchslug123456789012')
      .send({ name: 'Nope' })
    expect(patch.status).toBe(403)

    const del = await request(app).delete('/api/location-tags/nosuchslug123456789012')
    expect(del.status).toBe(403)
  })

  it('rejects empty create body', async () => {
    const org = await makeOrg('Tag Bad Body')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app).post('/api/location-tags').send({})
    expect(res.status).toBe(400)
  })

  it('assigns tags on a location via PATCH tagSlugs only', async () => {
    const org = await makeOrg('Tag Assign Org')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const tagRes = await request(app).post('/api/location-tags').send({ name: 'Greenfielded' })
    expect(tagRes.status).toBe(201)
    const tagSlug = tagRes.body.slug as string

    const locRes = await request(app)
      .post('/api/locations')
      .send({ name: 'Hub Hearing', type: 'physical' })
    expect(locRes.status).toBe(201)
    const locSlug = locRes.body.slug as string
    expect(locRes.body.tagSlugs).toEqual([])

    const patchRes = await request(app)
      .patch(`/api/locations/${locSlug}`)
      .send({ tagSlugs: [tagSlug] })
    expect(patchRes.status).toBe(200)
    expect(patchRes.body.tagSlugs).toEqual([tagSlug])

    const getRes = await request(app).get(`/api/locations/${locSlug}`)
    expect(getRes.status).toBe(200)
    expect(getRes.body.tagSlugs).toEqual([tagSlug])
  })

  it('replaces and clears tagSlugs with replace semantics', async () => {
    const org = await makeOrg('Tag Replace Org')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const tagA = await request(app).post('/api/location-tags').send({ name: 'Ohio' })
    const tagB = await request(app).post('/api/location-tags').send({ name: 'TPA pilot' })
    expect(tagA.status).toBe(201)
    expect(tagB.status).toBe(201)
    const slugA = tagA.body.slug as string
    const slugB = tagB.body.slug as string

    const locRes = await request(app)
      .post('/api/locations')
      .send({ name: 'Replace Hub', type: 'physical', tagSlugs: [slugA] })
    expect(locRes.status).toBe(201)
    const locSlug = locRes.body.slug as string
    expect(locRes.body.tagSlugs).toEqual([slugA])

    const replaced = await request(app)
      .patch(`/api/locations/${locSlug}`)
      .send({ tagSlugs: [slugB] })
    expect(replaced.status).toBe(200)
    expect(replaced.body.tagSlugs).toEqual([slugB])

    const cleared = await request(app).patch(`/api/locations/${locSlug}`).send({ tagSlugs: [] })
    expect(cleared.status).toBe(200)
    expect(cleared.body.tagSlugs).toEqual([])
  })

  it('rejects assigning another practice operating unit or tag', async () => {
    const orgA = await makeOrg('Tag Cross Org A')
    const orgB = await makeOrg('Tag Cross Org B')
    const userA = await makeUser(orgA)
    principal = adminPrincipal(userA.id, orgA)
    const app = makeTestApp(() => principal)

    const foreignOu = await AppDataSource.getRepository(OperatingUnit).save(
      AppDataSource.getRepository(OperatingUnit).create({
        orgId: orgB.id,
        name: 'Foreign OU',
        code: 'FX',
        deactivatedAt: null,
      }),
    )
    const foreignTag = await AppDataSource.getRepository(LocationTag).save(
      AppDataSource.getRepository(LocationTag).create({
        orgId: orgB.id,
        name: 'Foreign Tag',
        deactivatedAt: null,
      }),
    )

    const locRes = await request(app)
      .post('/api/locations')
      .send({ name: 'Own Site', type: 'physical' })
    expect(locRes.status).toBe(201)
    const locSlug = locRes.body.slug as string

    const ouPatch = await request(app)
      .patch(`/api/locations/${locSlug}`)
      .send({ operatingUnitSlug: foreignOu.slug })
    expect(ouPatch.status).toBe(400)

    const tagPatch = await request(app)
      .patch(`/api/locations/${locSlug}`)
      .send({ tagSlugs: [foreignTag.slug] })
    expect(tagPatch.status).toBe(400)
  })

  it('clears tag assignments when deactivating a location tag', async () => {
    const org = await makeOrg('Tag Clear Assign')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const tagRes = await request(app).post('/api/location-tags').send({ name: 'To Clear' })
    expect(tagRes.status).toBe(201)
    const tagSlug = tagRes.body.slug as string
    const tagId = tagRes.body.id as number

    const locRes = await request(app)
      .post('/api/locations')
      .send({ name: 'Tagged Site', type: 'physical', tagSlugs: [tagSlug] })
    expect(locRes.status).toBe(201)
    const locId = locRes.body.id as number

    const before = await AppDataSource.getRepository(LocationTagAssignment).find({
      where: { locationTagId: tagId },
    })
    expect(before).toHaveLength(1)
    expect(before[0]!.locationId).toBe(locId)

    const del = await request(app).delete(`/api/location-tags/${tagSlug}`)
    expect(del.status).toBe(204)

    const after = await AppDataSource.getRepository(LocationTagAssignment).find({
      where: { locationTagId: tagId },
    })
    expect(after).toHaveLength(0)
  })
})
