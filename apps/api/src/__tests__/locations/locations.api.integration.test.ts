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
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createLocationsRouter } from '../../routes/locations'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const portfolioContext = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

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

async function enableLocationsFeature(orgId: number): Promise<void> {
  const ovr = new OrgFeatureGrant()
  ovr.orgId = orgId
  ovr.roleKey = 'practice_manager'
  ovr.featureKey = 'org-admin.locations.manage'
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
  await enableLocationsFeature(saved.id)
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `loc-${generateSlug()}@example.com`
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

describeOrSkip('locations API enhancements (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('create echoes enum keys and hours; patch replaces / clears / preserves hours', async () => {
    const org = await makeOrg('Loc Enh Org')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const createRes = await request(app)
      .post('/api/locations')
      .send({
        name: 'Downtown',
        type: 'physical',
        clinicType: 'primary',
        tenure: 'owned',
        hasMortgage: true,
        operatingSchedule: 'full_time',
        operationalStatus: 'active',
        timeZone: 'America/Chicago',
        treatmentRoomCount: 4,
        squareFootage: 2500,
        hours: [
          { dayOfWeek: 1, opensAt: '09:00', closesAt: '17:00', isClosed: false },
          { dayOfWeek: 0, opensAt: null, closesAt: null, isClosed: true },
        ],
      })
      .expect(201)

    expect(createRes.body.clinicType).toBe('primary')
    expect(createRes.body.tenure).toBe('owned')
    expect(createRes.body.hasMortgage).toBe(true)
    expect(createRes.body.operatingSchedule).toBe('full_time')
    expect(createRes.body.operationalStatus).toBe('active')
    expect(createRes.body.timeZone).toBe('America/Chicago')
    expect(createRes.body.treatmentRoomCount).toBe(4)
    expect(createRes.body.hours).toEqual([
      { dayOfWeek: 0, opensAt: null, closesAt: null, isClosed: true },
      { dayOfWeek: 1, opensAt: '09:00', closesAt: '17:00', isClosed: false },
    ])

    const slug = createRes.body.slug as string

    const replaceRes = await request(app)
      .patch(`/api/locations/${slug}`)
      .send({
        hours: [{ dayOfWeek: 2, opensAt: '10:00', closesAt: '14:00', isClosed: false }],
      })
      .expect(200)
    expect(replaceRes.body.hours).toEqual([
      { dayOfWeek: 2, opensAt: '10:00', closesAt: '14:00', isClosed: false },
    ])

    const preserveRes = await request(app)
      .patch(`/api/locations/${slug}`)
      .send({ name: 'Downtown Renamed' })
      .expect(200)
    expect(preserveRes.body.name).toBe('Downtown Renamed')
    expect(preserveRes.body.hours).toEqual([
      { dayOfWeek: 2, opensAt: '10:00', closesAt: '14:00', isClosed: false },
    ])

    const clearRes = await request(app)
      .patch(`/api/locations/${slug}`)
      .send({ hours: [] })
      .expect(200)
    expect(clearRes.body.hours).toEqual([])
  })

  it('returns 400 for invalid enum key and over-max treatmentRoomCount', async () => {
    const org = await makeOrg('Loc Valid Org')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    await request(app)
      .post('/api/locations')
      .send({ name: 'Bad clinic', type: 'physical', clinicType: 'flagship' })
      .expect(400)

    await request(app)
      .post('/api/locations')
      .send({ name: 'Too many rooms', type: 'physical', treatmentRoomCount: 1000 })
      .expect(400)
  })

  it('Network create without ownerPracticeSlug is 400; reachable practice is 201 on that practice', async () => {
    const network = await makeOrg('Loc Net Owner')
    network.type = networkType
    network.isHipaaCe = false
    await AppDataSource.getRepository(Org).save(network)
    await enableLocationsFeature(network.id)

    const practice = await makeOrg('Loc Net Practice')
    const rel = new OrgRelationship()
    rel.sourceOrgId = network.id
    rel.targetOrgId = practice.id
    rel.context = portfolioContext
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    rel.metadata = null
    await AppDataSource.getRepository(OrgRelationship).save(rel)

    const user = await makeUser(network)
    principal = adminPrincipal(user.id, network)
    const app = makeTestApp(() => principal)

    const denied = await request(app).post('/api/locations').send({
      name: 'Orphan site',
      type: 'physical',
    })
    expect(denied.status).toBe(400)
    expect(String(denied.body.detail ?? denied.body.title ?? '')).toMatch(/owned by a practice/i)

    const created = await request(app).post('/api/locations').send({
      name: 'Hub site',
      type: 'physical',
      ownerPracticeSlug: practice.slug,
    })
    expect(created.status).toBe(201)
    expect(created.body.orgId).toBe(practice.id)
    expect(created.body.ownerOrgSlug).toBe(practice.slug)
  })
})
