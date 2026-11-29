import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Location } from '../../entities/Location'
import { LocationTag } from '../../entities/LocationTag'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgOperationalProfile } from '../../entities/OrgOperationalProfile'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createLocationTagsRouter } from '../../routes/locationTags'
import { createLocationsRouter } from '../../routes/locations'
import { createOperatingUnitsRouter } from '../../routes/operatingUnits'
import { createOrgProfileRouter } from '../../routes/orgProfile'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportServiceContext = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code

const CROSS_ORG_DENIED = '/problems/cross-org-denied'

async function makeOrg(name: string, type: number): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = type === practiceType
  o.isPracticeGroup = false
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  for (const roleKey of ['practice_manager', 'org_admin', 'org_user'] as const) {
    const grant = new OrgFeatureGrant()
    grant.orgId = saved.id
    grant.roleKey = roleKey
    grant.featureKey = 'operational.facilities.manage'
    grant.enabled = true
    await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
  }
  return saved
}

async function makeUser(org: Org, isAdmin: boolean): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `xorg-${generateSlug()}@example.com`
  u.firstName = 'Test'
  u.lastName = 'User'
  u.orgId = org.id
  u.isAdmin = isAdmin
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  u.lastLoginAt = null
  const saved = await AppDataSource.getRepository(User).save(u)
  if (org.type === networkType && !org.isPracticeGroup) {
    await seedNetworkIwmsAssignments(AppDataSource, saved.id, org.id)
  }
  return saved
}

async function linkEdge(source: Org, target: Org, context: number): Promise<void> {
  const rel = new OrgRelationship()
  rel.sourceOrgId = source.id
  rel.targetOrgId = target.id
  rel.context = context
  rel.isHipaaBa = false
  rel.deactivatedAt = null
  rel.metadata = null
  await AppDataSource.getRepository(OrgRelationship).save(rel)
}

/** A fresh principal per request: `orgContext` mutates the one it is given. */
function appFor(user: User, org: Org) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: unknown }).principal = testPrincipal({
      userId: user.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: user.isAdmin,
      orgType: org.type,
    })
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/location-tags', createLocationTagsRouter(AppDataSource))
  app.use('/api/locations', createLocationsRouter(AppDataSource))
  app.use('/api/operating-units', createOperatingUnitsRouter(AppDataSource))
  app.use('/api/org-profile', createOrgProfileRouter(AppDataSource))
  return app
}

async function memberRows(orgId: number) {
  const [tags, units, locations, profiles] = await Promise.all([
    AppDataSource.getRepository(LocationTag).find({ where: { orgId }, order: { id: 'ASC' } }),
    AppDataSource.getRepository(OperatingUnit).find({ where: { orgId }, order: { id: 'ASC' } }),
    AppDataSource.getRepository(Location).find({ where: { orgId }, order: { id: 'ASC' } }),
    AppDataSource.getRepository(OrgOperationalProfile).find({ where: { orgId } }),
  ])
  return {
    tags: tags.map((t) => ({ slug: t.slug, name: t.name, deactivatedAt: t.deactivatedAt })),
    units: units.map((u) => u.slug),
    locations: locations.map((l) => l.slug),
    profiles: profiles.map((p) => ({ notes: p.notes, deactivatedAt: p.deactivatedAt })),
  }
}

describeOrSkip('IWMS writes under X-Org-Context (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('refuses a read-edge portfolio org_user switched into a member practice, and changes nothing', async () => {
    const network = await makeOrg('XOrg Read Network', networkType)
    const member = await makeOrg('XOrg Read Member', practiceType)
    await linkEdge(network, member, portfolio)
    const reader = await makeUser(network, false)
    const tagRepo = AppDataSource.getRepository(LocationTag)
    const memberTag = await tagRepo.save(
      tagRepo.create({ orgId: member.id, name: 'Member tag', deactivatedAt: null }),
    )
    const before = await memberRows(member.id)

    const app = appFor(reader, network)
    const asMember = (req: request.Test) => req.set('X-Org-Context', member.slug)

    // Reads through the same switch still work, so the refusals below are the write edge.
    const read = await asMember(request(app).get('/api/location-tags'))
    expect(read.status).toBe(200)
    expect(read.body.some((t: { slug: string }) => t.slug === memberTag.slug)).toBe(true)

    const writes = {
      'POST /api/location-tags': await asMember(request(app).post('/api/location-tags')).send({
        name: 'Edge tag',
      }),
      'PATCH /api/location-tags/:slug': await asMember(
        request(app).patch(`/api/location-tags/${memberTag.slug}`),
      ).send({ name: 'Edge rename' }),
      'DELETE /api/location-tags/:slug': await asMember(
        request(app).delete(`/api/location-tags/${memberTag.slug}`),
      ),
      'POST /api/operating-units': await asMember(request(app).post('/api/operating-units')).send({
        name: 'Edge unit',
      }),
      'POST /api/locations': await asMember(request(app).post('/api/locations')).send({
        name: 'Edge clinic',
        type: 'physical',
      }),
      'PATCH /api/org-profile': await asMember(request(app).patch('/api/org-profile')).send({
        notes: 'Edge notes',
      }),
    }
    for (const [route, res] of Object.entries(writes)) {
      expect([route, res.status, res.body.type]).toEqual([route, 403, CROSS_ORG_DENIED])
    }
    expect(await memberRows(member.id)).toEqual(before)
  })

  it('lets a full-edge network admin write in a member practice through X-Org-Context', async () => {
    const network = await makeOrg('XOrg Full Network', networkType)
    const member = await makeOrg('XOrg Full Member', practiceType)
    await linkEdge(network, member, portfolio)
    const admin = await makeUser(network, true)
    const app = appFor(admin, network)

    const tag = await request(app)
      .post('/api/location-tags')
      .set('X-Org-Context', member.slug)
      .send({ name: 'Full tag' })
    expect(tag.status).toBe(201)
    expect(tag.body.orgId).toBe(member.id)

    const unit = await request(app)
      .post('/api/operating-units')
      .set('X-Org-Context', member.slug)
      .send({ name: 'Full unit' })
    expect(unit.status).toBe(201)
  })

  it('lets a Support Service non-admin write in a covered practice through X-Org-Context', async () => {
    const ss = await makeOrg('XOrg SS', supportType)
    const network = await makeOrg('XOrg SS Network', networkType)
    const practice = await makeOrg('XOrg SS Practice', practiceType)
    await linkEdge(ss, network, supportServiceContext)
    await linkEdge(network, practice, portfolio)
    const ssUser = await makeUser(ss, false)
    const app = appFor(ssUser, ss)

    const tag = await request(app)
      .post('/api/location-tags')
      .set('X-Org-Context', practice.slug)
      .send({ name: 'SS tag' })
    expect(tag.status).toBe(201)
    expect(tag.body.orgId).toBe(practice.id)
  })
})
