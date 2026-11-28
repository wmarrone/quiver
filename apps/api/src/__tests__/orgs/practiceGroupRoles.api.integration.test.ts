import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  generateSlug,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../entities/OperatingUnitMemberLocation'
import type { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import type { User } from '../../entities/User'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import {
  attachTestAuthDomain as attachAuthDomain,
  createOrgWithMaterializedGrants as createOrgWithGrants,
  makePracticeGroupTestApp,
  saveTestMembership,
  saveTestUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code
const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code
const PORTFOLIO_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const UNITS_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
const PRACTICE_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code

const makeApp = (getSession: () => SessionState | undefined) =>
  makePracticeGroupTestApp(getSession, { includeIwms: true })

async function createUserWithMembership(
  org: Org,
  opts: { isAdmin: boolean; isProvider: boolean; nonclinicalScope?: number; domain?: string },
): Promise<User> {
  const saved = await saveTestUser(org, { ...opts, prefix: 'pgapi' })
  await saveTestMembership(saved.id, org.id, {
    isAdmin: opts.isAdmin,
    isProvider: opts.isProvider,
    nonclinicalScope: opts.nonclinicalScope ?? PRACTICE_SCOPE,
  })
  return saved
}

describeOrSkip('QVR-261-AC3/AC4/AC8/AC10: practice-group API integration', () => {
  let openedConnection = false

  beforeAll(async () => {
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

  it('QVR-261-AC3: enforces IWMS Manager-only by default and lets Provider diverge from PCC via overrides', async () => {
    const platform = await createOrgWithGrants(`AC3 Platform ${generateSlug()}`, PLATFORM_TYPE)
    const operator = await createUserWithMembership(platform, { isAdmin: true, isProvider: false })
    const pg = await createOrgWithGrants(`AC3 PG ${generateSlug()}`, NETWORK_TYPE, true)
    const practice = await createOrgWithGrants(`AC3 Member ${generateSlug()}`, AUD_PRACTICE_TYPE)

    const relRepo = AppDataSource.getRepository(OrgRelationship)
    await relRepo.save(
      relRepo.create({
        sourceOrgId: pg.id,
        targetOrgId: practice.id,
        context: PORTFOLIO_CTX,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )

    const manager = await createUserWithMembership(pg, { isAdmin: true, isProvider: false })
    const providerA = await createUserWithMembership(pg, { isAdmin: false, isProvider: true })
    const providerB = await createUserWithMembership(pg, { isAdmin: false, isProvider: true })

    let currentSession: SessionState | undefined
    const app = makeApp(() => currentSession)

    // Manager gets 200/201 on IWMS routes.
    currentSession = { userId: manager.id }
    expect((await request(app).get('/api/vendor-contracts')).status).toBe(200)
    expect((await request(app).get('/api/ops-licenses')).status).toBe(200)
    expect((await request(app).get('/api/equipment')).status).toBe(200)
    const locCreate = await request(app)
      .post('/api/locations')
      .send({
        name: `AC3 Mgr Loc ${generateSlug()}`,
        type: 'physical',
        ownerPracticeSlug: practice.slug,
      })
    expect(locCreate.status).toBe(201)

    // Provider gets 403 (forbidden capability gate) on IWMS routes (including GET /api/locations, which is decoupled from vcp.planner).
    currentSession = { userId: providerA.id }
    const provVcDeny = await request(app).get('/api/vendor-contracts')
    expect(provVcDeny.status).toBe(403)
    expect(provVcDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    expect(provVcDeny.body.detail).toBe('You do not have access to this capability.')
    const provLicDeny = await request(app).get('/api/ops-licenses')
    expect(provLicDeny.status).toBe(403)
    expect(provLicDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    const provEqDeny = await request(app).get('/api/equipment')
    expect(provEqDeny.status).toBe(403)
    expect(provEqDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    const provLocDeny = await request(app)
      .post('/api/locations')
      .send({
        name: `AC3 Prov Denied ${generateSlug()}`,
        type: 'physical',
        ownerPracticeSlug: practice.slug,
      })
    expect(provLocDeny.status).toBe(403)
    expect(provLocDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    expect((await request(app).get('/api/locations')).status).toBe(403)

    // Clear isProvider on providerB -> PCC.
    currentSession = { userId: manager.id }
    const patchPcc = await request(app)
      .patch(`/api/users/${providerB.slug}/memberships/${pg.slug}`)
      .send({ isProvider: false })
    expect(patchPcc.status).toBe(200)
    expect(patchPcc.body.isProvider).toBe(false)

    // Enable operational.facilities.manage for practice_provider ONLY (keep practice_pcc off).
    currentSession = { userId: operator.id }
    const currentOverrides = await request(app).get(`/api/orgs/${pg.slug}/feature-access/overrides`)
    expect(currentOverrides.status).toBe(200)
    const nextGrants = (
      currentOverrides.body.featureOverrides as Array<{
        roleKey: string
        featureKey: string
        enabled: boolean
      }>
    ).map((g) =>
      g.roleKey === 'practice_provider' && g.featureKey === 'operational.facilities.manage'
        ? { ...g, enabled: true }
        : g,
    )
    const putOverrides = await request(app)
      .put(`/api/orgs/${pg.slug}/feature-access/overrides`)
      .send({ featureOverrides: nextGrants })
    expect(putOverrides.status).toBe(204)

    // Provider now gets 200 on facilities reads and clears the POST /api/locations feature guard
    // (reaching controller 400 validation rather than 403 featureDisabled); PCC still gets 403 featureDisabled.
    currentSession = { userId: providerA.id }
    expect((await request(app).get('/api/vendor-contracts')).status).toBe(200)
    expect((await request(app).get('/api/ops-licenses')).status).toBe(200)
    const provLoc = await request(app)
      .post('/api/locations')
      .send({
        name: `AC3 Prov Allowed ${generateSlug()}`,
        type: 'physical',
      })
    expect(provLoc.status).toBe(400)

    currentSession = { userId: providerB.id }
    const pccVcDeny = await request(app).get('/api/vendor-contracts')
    expect(pccVcDeny.status).toBe(403)
    expect(pccVcDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    const pccLicDeny = await request(app).get('/api/ops-licenses')
    expect(pccLicDeny.status).toBe(403)
    expect(pccLicDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    const pccLocDeny = await request(app)
      .post('/api/locations')
      .send({
        name: `AC3 PCC Denied ${generateSlug()}`,
        type: 'physical',
      })
    expect(pccLocDeny.status).toBe(403)
    expect(pccLocDeny.body.type).toBe(PROBLEM_TYPES.forbidden)
    expect(pccLocDeny.body.detail).toBe('You do not have access to this capability.')
  })

  it('QVR-261-AC4 & AC8: allows Provider on practice groups, rejects on regular Network/Support/Investor (422), and enforces explicit re-add & home-org move', async () => {
    const platform = await createOrgWithGrants(`AC4 Platform ${generateSlug()}`, PLATFORM_TYPE)
    const operator = await createUserWithMembership(platform, { isAdmin: true, isProvider: false })
    const pg = await createOrgWithGrants(`AC4 PG ${generateSlug()}`, NETWORK_TYPE, true)
    const pg2 = await createOrgWithGrants(`AC8 PG2 ${generateSlug()}`, NETWORK_TYPE, true)
    const net = await createOrgWithGrants(`AC4 Net ${generateSlug()}`, NETWORK_TYPE, false)
    const support = await createOrgWithGrants(`AC4 Sup ${generateSlug()}`, SUPPORT_TYPE, false)
    const investor = await createOrgWithGrants(`AC4 Inv ${generateSlug()}`, INVESTOR_TYPE, false)
    const practice = await createOrgWithGrants(`AC4 Prac ${generateSlug()}`, AUD_PRACTICE_TYPE)
    const testDomain = `ac4-${generateSlug()}.test.example`
    await attachAuthDomain(testDomain, pg, [pg, pg2, net, support, investor, practice])

    const pgMgr = await createUserWithMembership(pg, {
      isAdmin: true,
      isProvider: false,
      domain: testDomain,
    })
    const netAdmin = await createUserWithMembership(net, {
      isAdmin: true,
      isProvider: false,
      domain: testDomain,
    })
    const supAdmin = await createUserWithMembership(support, {
      isAdmin: true,
      isProvider: false,
      domain: testDomain,
    })

    let currentSession: SessionState | undefined
    const app = makeApp(() => currentSession)

    // AC4 + AC8(1): POST /api/users on practice group with isProvider omitted -> PCC.
    currentSession = { userId: pgMgr.id }
    const pccCreated = await request(app)
      .post('/api/users')
      .send({
        email: `ac8-pcc-${generateSlug()}@${testDomain}`,
        isAdmin: false,
        nonclinicalScope: 'practice',
      })
    expect(pccCreated.status).toBe(201)
    expect(pccCreated.body.isProvider).toBe(false)
    currentSession = { userId: pccCreated.body.id }
    expect((await request(app).get('/api/_test/principal')).body.roleKeys).toEqual(['practice_pcc'])

    // AC4 + AC8(2): POST /api/users on practice group with isProvider: true -> Provider.
    currentSession = { userId: pgMgr.id }
    const provCreated = await request(app)
      .post('/api/users')
      .send({
        email: `ac8-prov-${generateSlug()}@${testDomain}`,
        isAdmin: false,
        isProvider: true,
        nonclinicalScope: 'practice',
      })
    expect(provCreated.status).toBe(201)
    expect(provCreated.body.isProvider).toBe(true)
    currentSession = { userId: provCreated.body.id }
    expect((await request(app).get('/api/_test/principal')).body.roleKeys).toEqual([
      'practice_provider',
    ])

    // AC4: PATCH /api/users/:slug toggling isProvider on practice group succeeds (200).
    currentSession = { userId: pgMgr.id }
    const patchedProv = await request(app)
      .patch(`/api/users/${pccCreated.body.slug}`)
      .send({ isProvider: true })
    expect(patchedProv.status).toBe(200)
    expect(patchedProv.body.isProvider).toBe(true)

    // AC4 denial: isProvider: true rejected with 422 on regular Network, Support Service, Investor.
    // Operator administers Investor via X-Org-Context because investor-origin sessions are read-only.
    for (const [callerUser, targetOrg, useCrossOrg] of [
      [netAdmin, net, false],
      [supAdmin, support, false],
      [operator, investor, true],
    ] as const) {
      currentSession = { userId: callerUser.id }
      const createReq = request(app).post('/api/users')
      if (useCrossOrg) createReq.set('X-Org-Context', targetOrg.slug)
      const createDenied = await createReq.send({
        email: `ac4-deny-${generateSlug()}@${testDomain}`,
        isAdmin: false,
        isProvider: true,
      })
      expect(createDenied.status).toBe(422)
      expect(createDenied.body.type).toBe(PROBLEM_TYPES.invalidRole)
      expect(String(createDenied.body.detail)).toMatch(/practice and practice-group/i)

      currentSession = { userId: operator.id }
      const memDenied = await request(app)
        .post(`/api/users/${pccCreated.body.slug}/memberships`)
        .set('X-Org-Context', pg.slug)
        .send({ orgSlug: targetOrg.slug, isAdmin: false, isProvider: true })
      expect(memDenied.status).toBe(422)
      expect(memDenied.body.type).toBe(PROBLEM_TYPES.invalidRole)
    }

    // AC8(3) Q-4 explicit re-add: deactivate a Provider membership, re-add omitting isProvider -> PCC.
    const dualUser = await createUserWithMembership(practice, {
      isAdmin: false,
      isProvider: true,
      domain: testDomain,
    })
    currentSession = { userId: operator.id }
    const addProv = await request(app)
      .post(`/api/users/${dualUser.slug}/memberships`)
      .set('X-Org-Context', practice.slug)
      .send({
        orgSlug: pg.slug,
        isAdmin: false,
        isProvider: true,
        nonclinicalScope: 'practice',
      })
    expect(addProv.status).toBe(201)
    expect(addProv.body.isProvider).toBe(true)

    const delMem = await request(app)
      .delete(`/api/users/${dualUser.slug}/memberships/${pg.slug}`)
      .set('X-Org-Context', practice.slug)
    expect(delMem.status).toBe(204)

    const readdOmitted = await request(app)
      .post(`/api/users/${dualUser.slug}/memberships`)
      .set('X-Org-Context', practice.slug)
      .send({ orgSlug: pg.slug, isAdmin: false, nonclinicalScope: 'practice' })
    expect(readdOmitted.status).toBe(201)
    expect(readdOmitted.body.isProvider).toBe(false)

    // AC8(5): PUT /api/users/:slug/home-org moving practice Provider into PG carries isProvider: true; non-provider yields PCC.
    const pracProvider = await createUserWithMembership(practice, {
      isAdmin: false,
      isProvider: true,
      domain: testDomain,
    })
    const pracPcc = await createUserWithMembership(practice, {
      isAdmin: false,
      isProvider: false,
      domain: testDomain,
    })

    currentSession = { userId: operator.id }
    const moveProv = await request(app)
      .put(`/api/users/${pracProvider.slug}/home-org`)
      .send({ orgSlug: pg2.slug })
    expect(moveProv.status).toBe(200)
    expect(moveProv.body.isProvider).toBe(true)

    const movePcc = await request(app)
      .put(`/api/users/${pracPcc.slug}/home-org`)
      .send({ orgSlug: pg2.slug })
    expect(movePcc.status).toBe(200)
    expect(movePcc.body.isProvider).toBe(false)

    currentSession = { userId: pracProvider.id }
    expect((await request(app).get('/api/_test/principal')).body.roleKeys).toEqual([
      'practice_provider',
    ])
    currentSession = { userId: pracPcc.id }
    expect((await request(app).get('/api/_test/principal')).body.roleKeys).toEqual(['practice_pcc'])
  })

  it('QVR-261-AC10: enforces PCC impersonation denial on IWMS and preserves unit-scoped X-Org-Context drill-down', async () => {
    const platform = await createOrgWithGrants(`AC10 Platform ${generateSlug()}`, PLATFORM_TYPE)
    const operator = await createUserWithMembership(platform, { isAdmin: true, isProvider: false })
    const pg = await createOrgWithGrants(`AC10 PG ${generateSlug()}`, NETWORK_TYPE, true)
    const practice = await createOrgWithGrants(`AC10 Member ${generateSlug()}`, AUD_PRACTICE_TYPE)

    const relRepo = AppDataSource.getRepository(OrgRelationship)
    await relRepo.save(
      relRepo.create({
        sourceOrgId: pg.id,
        targetOrgId: practice.id,
        context: PORTFOLIO_CTX,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )

    const pgPcc = await createUserWithMembership(pg, { isAdmin: false, isProvider: false })
    const scopedMgr = await createUserWithMembership(pg, {
      isAdmin: true,
      isProvider: false,
      nonclinicalScope: UNITS_SCOPE,
    })

    // Seed two locations on member practice, only one inside the Manager's group unit.
    const locRepo = AppDataSource.getRepository(Location)
    const locInUnit = await locRepo.save(
      locRepo.create({
        orgId: practice.id,
        name: `AC10 In-Unit ${generateSlug()}`,
        type: 'physical',
        deactivatedAt: null,
      }),
    )
    const locOutOfUnit = await locRepo.save(
      locRepo.create({
        orgId: practice.id,
        name: `AC10 Out-Unit ${generateSlug()}`,
        type: 'physical',
        deactivatedAt: null,
      }),
    )
    const unit = await AppDataSource.getRepository(OperatingUnit).save(
      AppDataSource.getRepository(OperatingUnit).create({
        orgId: pg.id,
        name: `AC10 Group Unit ${generateSlug()}`,
        code: null,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(OperatingUnitMemberLocation).save(
      AppDataSource.getRepository(OperatingUnitMemberLocation).create({
        groupUnitId: unit.id,
        locationId: locInUnit.id,
      }),
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: scopedMgr.id,
        orgId: pg.id,
        operatingUnitId: unit.id,
      }),
    )

    let currentSession: SessionState | undefined
    const app = makeApp(() => currentSession)

    // (1) Impersonating a practice-group PCC derives ['practice_pcc'] and denies IWMS with 403.
    currentSession = { userId: operator.id, session: { actingAsUserId: pgPcc.id } }
    const impPrincipal = await request(app).get('/api/_test/principal')
    expect(impPrincipal.status).toBe(200)
    expect(impPrincipal.body.roleKeys).toEqual(['practice_pcc'])
    expect((await request(app).get('/api/vendor-contracts')).status).toBe(403)
    expect((await request(app).get('/api/equipment')).status).toBe(403)

    // (2) Unit-scoped practice-group Manager drilling into member practice via X-Org-Context sees only locInUnit.
    currentSession = { userId: scopedMgr.id }
    const listRes = await request(app).get('/api/locations').set('X-Org-Context', practice.slug)
    expect(listRes.status).toBe(200)
    const returnedSlugs = (listRes.body as Array<{ slug: string }>).map((l) => l.slug)
    expect(returnedSlugs).toContain(locInUnit.slug)
    expect(returnedSlugs).not.toContain(locOutOfUnit.slug)

    const outOfUnitRes = await request(app)
      .get(`/api/locations/${locOutOfUnit.slug}`)
      .set('X-Org-Context', practice.slug)
    expect(outOfUnitRes.status).toBe(404)
  })
})
