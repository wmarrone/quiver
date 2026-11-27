import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OperatingUnitMemberUnit } from '../../entities/OperatingUnitMemberUnit'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { VcpPlan } from '../../entities/VcpPlan'
import { VcpPlanUnit } from '../../entities/VcpPlanUnit'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createOperatingUnitsRouter } from '../../routes/operatingUnits'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const portfolioContext = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const noneScope = NONCLINICAL_SCOPE_BY_KEY.get('none')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code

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
  app.use('/api/operating-units', createOperatingUnitsRouter(AppDataSource))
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
  opts?: {
    enableFacilities?: boolean
    enablePlanner?: boolean
    enableEquipment?: boolean
    type?: number
    isPracticeGroup?: boolean
  },
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = opts?.type ?? practiceType
  o.isHipaaCe = true
  o.isPracticeGroup = opts?.isPracticeGroup ?? false
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  if (opts?.enableFacilities !== false) {
    await enableFeature(saved.id, 'operational.facilities.manage')
  }
  if (opts?.enablePlanner) {
    await enableFeature(saved.id, 'vcp.planner')
  }
  if (opts?.enableEquipment) {
    await enableFeature(saved.id, 'operational.equipment.manage')
  }
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `ou-${generateSlug()}@example.com`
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

describeOrSkip('operating-units API (set QUIVER_INTEGRATION_DB=1)', () => {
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

  it('CRUD operating unit in own org', async () => {
    const org = await makeOrg('OU Own Org')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const createRes = await request(app)
      .post('/api/operating-units')
      .send({ name: 'Midwest Region', code: 'MW' })
    expect(createRes.status).toBe(201)
    expect(createRes.body.name).toBe('Midwest Region')
    expect(createRes.body.code).toBe('MW')
    expect(createRes.body.slug).toBeTruthy()
    expect(createRes.body.ownerOrgSlug).toBe(org.slug)
    const slug = createRes.body.slug as string

    const list = await request(app).get('/api/operating-units')
    expect(list.status).toBe(200)
    expect(list.body.some((u: { slug: string }) => u.slug === slug)).toBe(true)

    const getRes = await request(app).get(`/api/operating-units/${slug}`)
    expect(getRes.status).toBe(200)
    expect(getRes.body.name).toBe('Midwest Region')

    const patch = await request(app)
      .patch(`/api/operating-units/${slug}`)
      .send({ name: 'ENT-based clinics', code: 'ENT' })
    expect(patch.status).toBe(200)
    expect(patch.body.name).toBe('ENT-based clinics')
    expect(patch.body.code).toBe('ENT')

    const del = await request(app).delete(`/api/operating-units/${slug}`)
    expect(del.status).toBe(204)

    const gone = await request(app).get(`/api/operating-units/${slug}`)
    expect(gone.status).toBe(404)
  })

  it('returns 403 when operational features are not enabled for the org', async () => {
    const org = await makeOrg('OU No Feature', { enableFacilities: false })
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app).get('/api/operating-units')
    expect(res.status).toBe(403)
  })

  it('allows planner-only principals to list but not create operating units', async () => {
    const org = await makeOrg('OU Planner Only', {
      enableFacilities: false,
      enablePlanner: true,
    })
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const list = await request(app).get('/api/operating-units')
    expect(list.status).toBe(200)
    expect(Array.isArray(list.body)).toBe(true)

    const create = await request(app).post('/api/operating-units').send({ name: 'Should Fail' })
    expect(create.status).toBe(403)
  })

  it('allows equipment-only principals to list but not create operating units', async () => {
    const org = await makeOrg('OU Equipment Only', {
      enableFacilities: false,
      enableEquipment: true,
    })
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const list = await request(app).get('/api/operating-units')
    expect(list.status).toBe(200)
    expect(Array.isArray(list.body)).toBe(true)

    const create = await request(app).post('/api/operating-units').send({ name: 'Should Fail' })
    expect(create.status).toBe(403)

    const patch = await request(app)
      .patch('/api/operating-units/nosuchslug123456789012')
      .send({ name: 'Nope' })
    expect(patch.status).toBe(403)

    const del = await request(app).delete('/api/operating-units/nosuchslug123456789012')
    expect(del.status).toBe(403)
  })

  it('rejects empty create body', async () => {
    const org = await makeOrg('OU Bad Body')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const res = await request(app).post('/api/operating-units').send({})
    expect(res.status).toBe(400)
  })

  it('rejects duplicate code within the same practice', async () => {
    const org = await makeOrg('OU Dup Code')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const first = await request(app)
      .post('/api/operating-units')
      .send({ name: 'Unit A', code: 'DUP1' })
    expect(first.status).toBe(201)

    const second = await request(app)
      .post('/api/operating-units')
      .send({ name: 'Unit B', code: 'DUP1' })
    expect(second.status).toBe(409)
    expect(String(second.body.title ?? second.body.detail ?? '')).toMatch(/code/i)
  })

  it('clears locations, plan bindings, and code when deactivating an operating unit', async () => {
    const org = await makeOrg('OU Clear Locs')
    const user = await makeUser(org)
    principal = adminPrincipal(user.id, org)
    const app = makeTestApp(() => principal)

    const createRes = await request(app)
      .post('/api/operating-units')
      .send({ name: 'To Clear', code: 'CLR' })
    expect(createRes.status).toBe(201)
    const ouId = createRes.body.id as number
    const slug = createRes.body.slug as string

    const loc = new Location()
    loc.orgId = org.id
    loc.name = 'Site under OU'
    loc.type = 'physical'
    loc.country = 'US'
    loc.operatingUnitId = ouId
    loc.deactivatedAt = null
    const savedLoc = await AppDataSource.getRepository(Location).save(loc)
    expect(savedLoc.operatingUnitId).toBe(ouId)

    const plan = await AppDataSource.getRepository(VcpPlan).save(
      AppDataSource.getRepository(VcpPlan).create({
        orgId: org.id,
        name: 'Plan with OU bind',
        status: 'draft',
        kind: 'calculator',
        startDate: null,
        endDate: null,
        projectionMonths: 36,
        defaultModel: null,
        notes: null,
        deactivatedAt: null,
      }),
    )
    const planUnit = await AppDataSource.getRepository(VcpPlanUnit).save(
      AppDataSource.getRepository(VcpPlanUnit).create({
        planId: plan.id,
        groupId: null,
        label: 'OU site',
        targetOrgId: org.id,
        locationId: null,
        operatingUnitId: ouId,
        scopeKey: `org:${org.id}:ou:${ouId}`,
        model: { base: {} as never },
        sortOrder: 0,
        deactivatedAt: null,
      }),
    )

    const del = await request(app).delete(`/api/operating-units/${slug}`)
    expect(del.status).toBe(204)

    const reloadedLoc = await AppDataSource.getRepository(Location).findOne({
      where: { id: savedLoc.id },
    })
    expect(reloadedLoc?.operatingUnitId).toBeNull()

    const reloadedOu = await AppDataSource.getRepository(OperatingUnit).findOne({
      where: { id: ouId },
    })
    expect(reloadedOu?.deactivatedAt).not.toBeNull()
    expect(reloadedOu?.code).toBeNull()

    const reloadedUnit = await AppDataSource.getRepository(VcpPlanUnit).findOne({
      where: { id: planUnit.id },
    })
    expect(reloadedUnit?.operatingUnitId).toBeNull()
    expect(reloadedUnit?.targetOrgId).toBeNull()
    expect(reloadedUnit?.locationId).toBeNull()
    expect(reloadedUnit?.scopeKey).toBeNull()

    const reuse = await request(app)
      .post('/api/operating-units')
      .send({ name: 'Reuse CLR', code: 'CLR' })
    expect(reuse.status).toBe(201)
    expect(reuse.body.code).toBe('CLR')
  })

  it('creates a group unit on a practice-group Network and replaces members', async () => {
    const group = await makeOrg('PG Waterloo Group', {
      type: networkType,
      isPracticeGroup: true,
    })
    const pracA = await makeOrg('PG Practice A')
    const pracB = await makeOrg('PG Practice B')
    await AppDataSource.getRepository(OrgRelationship).save(
      AppDataSource.getRepository(OrgRelationship).create({
        sourceOrgId: group.id,
        targetOrgId: pracA.id,
        context: portfolioContext,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(OrgRelationship).save(
      AppDataSource.getRepository(OrgRelationship).create({
        sourceOrgId: group.id,
        targetOrgId: pracB.id,
        context: portfolioContext,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )
    const user = await makeUser(group)
    principal = adminPrincipal(user.id, group)
    const app = makeTestApp(() => principal)

    const leafA = await request(app)
      .post('/api/operating-units')
      .send({ name: 'Waterloo A', ownerPracticeSlug: pracA.slug })
    expect(leafA.status).toBe(201)
    expect(leafA.body.kind).toBe('leaf')

    const leafB = await request(app)
      .post('/api/operating-units')
      .send({ name: 'Waterloo B', ownerPracticeSlug: pracB.slug })
    expect(leafB.status).toBe(201)

    const groupUnit = await request(app).post('/api/operating-units').send({ name: 'Waterloo' })
    expect(groupUnit.status).toBe(201)
    expect(groupUnit.body.kind).toBe('group')
    expect(groupUnit.body.ownerOrgSlug).toBe(group.slug)
    expect(groupUnit.body.memberLeafUnits).toEqual([])

    const locA = await AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId: pracA.id,
        name: 'Waterloo A site',
        type: 'physical',
        country: 'US',
        operatingUnitId: leafA.body.id as number,
        deactivatedAt: null,
      }),
    )

    const members = await request(app)
      .put(`/api/operating-units/${groupUnit.body.slug as string}/members`)
      .send({
        leafUnitSlugs: [leafA.body.slug, leafB.body.slug],
        locationSlugs: [],
      })
    expect(members.status).toBe(200)
    expect(members.body.memberLeafUnits.map((m: { slug: string }) => m.slug).sort()).toEqual(
      [leafA.body.slug, leafB.body.slug].sort(),
    )

    const got = await request(app).get(`/api/operating-units/${groupUnit.body.slug as string}`)
    expect(got.status).toBe(200)
    expect(got.body.kind).toBe('group')
    expect(got.body.memberLeafUnits).toHaveLength(2)

    const del = await request(app).delete(`/api/operating-units/${groupUnit.body.slug as string}`)
    expect(del.status).toBe(204)
    const reloadedLoc = await AppDataSource.getRepository(Location).findOne({
      where: { id: locA.id },
    })
    expect(reloadedLoc?.operatingUnitId).toBe(leafA.body.id)
    const links = await AppDataSource.getRepository(OperatingUnitMemberUnit).find({
      where: { groupUnitId: groupUnit.body.id as number },
    })
    expect(links).toEqual([])
  })

  it('rejects a group unit on a regular Network without ownerPracticeSlug', async () => {
    const net = await makeOrg('Regular MSO', { type: networkType, isPracticeGroup: false })
    const user = await makeUser(net)
    principal = adminPrincipal(user.id, net)
    const app = makeTestApp(() => principal)

    const res = await request(app).post('/api/operating-units').send({ name: 'No owner' })
    expect(res.status).toBe(400)
    expect(String(res.body.detail ?? res.body.title ?? '')).toMatch(
      /practice-group|ownerPracticeSlug/i,
    )
  })

  it('backfills active practice-group memberships from none to entire-group', async () => {
    const group = await makeOrg('PG Backfill', { type: networkType, isPracticeGroup: true })
    const user = await makeUser(group)
    await AppDataSource.getRepository(UserOrgMembership).save(
      Object.assign(new UserOrgMembership(), {
        userId: user.id,
        orgId: group.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: noneScope,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.query(
      `
      UPDATE \`user_org_membership\` m
      INNER JOIN \`org\` o ON o.id = m.org_id
      SET m.nonclinical_scope = 1
      WHERE m.deactivated_at IS NULL
        AND o.is_practice_group = 1
        AND o.deactivated_at IS NULL
        AND m.nonclinical_scope = 0
        AND m.user_id = ?
        AND m.org_id = ?
      `,
      [user.id, group.id],
    )
    const row = await AppDataSource.getRepository(UserOrgMembership).findOne({
      where: { userId: user.id, orgId: group.id },
    })
    expect(row?.nonclinicalScope).toBe(practiceScope)
  })
})
