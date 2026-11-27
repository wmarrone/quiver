import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createPrincipalMiddleware } from '../../middleware/principal'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import { createMeRouter } from '../../routes/me'
import { createOrgsRouter } from '../../routes/orgs'
import { replaceOrgFeatureGrants } from '../../services/featureAccess/materializeOrgFeatureGrants'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code
const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code
const SUPPORT_EDGE_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

interface SessionState {
  userId: number
}

function makeTestApp(getSession: () => SessionState | undefined) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const s = getSession()
    const r = req as unknown as Record<string, unknown>
    if (s != null) {
      r.isAuthenticated = () => true
      r.user = { id: s.userId }
      r.session = {}
    } else {
      r.isAuthenticated = () => false
    }
    next()
  })
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use(
    '/api',
    createPrincipalMiddleware(AppDataSource),
    createImpersonationMiddleware(AppDataSource),
    createOrgContextMiddleware(AppDataSource),
  )
  app.use('/api/me', createMeRouter(AppDataSource))
  app.use('/api/orgs', createOrgsRouter(AppDataSource))
  app.get('/api/_test/principal', (req, res) => {
    res.json({ roleKeys: req.principal?.roleKeys ?? [] })
  })
  return app
}

async function makeOrg(
  name: string,
  type: number,
  isPracticeGroup = false,
  seedGrants = false,
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = isPracticeGroup || type === AUD_PRACTICE_TYPE
  o.isPracticeGroup = isPracticeGroup
  o.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(o)
  if (seedGrants) {
    await AppDataSource.transaction(async (em) => {
      await replaceOrgFeatureGrants(em, saved.id, saved.type, saved.isPracticeGroup, null)
    })
  }
  return saved
}

async function makeUser(
  org: Org,
  opts: { isAdmin?: boolean; isProvider?: boolean } = {},
): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `pgflip-${generateSlug()}@example.com`
  u.firstName = 'T'
  u.lastName = 'U'
  u.orgId = org.id
  u.isAdmin = opts.isAdmin ?? true
  u.isProvider = opts.isProvider ?? false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function makeMembership(
  userId: number,
  orgId: number,
  opts: {
    isAdmin: boolean
    isProvider: boolean
    nonclinicalScope?: number
    deactivatedAt?: Date | null
  },
): Promise<UserOrgMembership> {
  const repo = AppDataSource.getRepository(UserOrgMembership)
  return repo.save(
    repo.create({
      userId,
      orgId,
      isAdmin: opts.isAdmin,
      isProvider: opts.isProvider,
      nonclinicalScope: opts.nonclinicalScope ?? 1,
      deactivatedAt: opts.deactivatedAt ?? null,
    }),
  )
}

async function attachSupportClientBa(sourceOrgId: number, targetOrgId: number): Promise<void> {
  const repo = AppDataSource.getRepository(OrgRelationship)
  await repo.save(
    repo.create({
      sourceOrgId,
      targetOrgId,
      context: SUPPORT_EDGE_CTX,
      isHipaaBa: true,
      deactivatedAt: null,
    }),
  )
}

async function setupOperator(): Promise<{ platform: Org; operator: User }> {
  const platform = await makeOrg(`PG Flip Platform ${generateSlug()}`, PLATFORM_TYPE, false, true)
  const operator = await makeUser(platform, { isAdmin: true, isProvider: false })
  await makeMembership(operator.id, platform.id, { isAdmin: true, isProvider: false })
  return { platform, operator }
}

describeOrSkip(
  'practice-group flip backfill & QVR-261-AC5 / BH261P-1 (set QUIVER_INTEGRATION_DB=1)',
  () => {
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

    it('upgrades none memberships when the practice-group flag turns on', async () => {
      const { operator } = await setupOperator()
      const net = await makeOrg(`PG Flip Network ${generateSlug()}`, NETWORK_TYPE, false, true)
      const member = await makeUser(net, { isAdmin: true, isProvider: false })
      await makeMembership(member.id, net.id, {
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: 0,
      })

      const app = makeTestApp(() => ({ userId: operator.id }))
      const res = await request(app).patch(`/api/orgs/${net.slug}`).send({ isPracticeGroup: true })
      expect(res.status).toBe(200)
      expect(res.body.isPracticeGroup).toBe(true)

      const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: member.id, orgId: net.id },
      })
      expect(membership?.nonclinicalScope).toBe(1)
    })

    it('blocks turning the flag off while an active group unit exists (AC5 case 7)', async () => {
      const { operator } = await setupOperator()
      const group = await makeOrg(`PG Flip Off Group ${generateSlug()}`, NETWORK_TYPE, true, true)
      await AppDataSource.getRepository(OperatingUnit).save(
        AppDataSource.getRepository(OperatingUnit).create({
          orgId: group.id,
          name: 'Blocked group unit',
          code: null,
          deactivatedAt: null,
        }),
      )

      const app = makeTestApp(() => ({ userId: operator.id }))
      const res = await request(app)
        .patch(`/api/orgs/${group.slug}`)
        .send({ isPracticeGroup: false })
      expect(res.status).toBe(400)
      expect(String(res.body.detail ?? '')).toMatch(/operating units/i)
    })

    it('is a no-op for memberships when the flag is already on', async () => {
      const { operator } = await setupOperator()
      const group = await makeOrg(`PG Flip Noop Group ${generateSlug()}`, NETWORK_TYPE, true, true)
      const member = await makeUser(group, { isAdmin: false, isProvider: false })
      await makeMembership(member.id, group.id, {
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 2,
      })

      const app = makeTestApp(() => ({ userId: operator.id }))
      const res = await request(app)
        .patch(`/api/orgs/${group.slug}`)
        .send({ isPracticeGroup: true, name: `PG Flip Noop Renamed ${generateSlug()}` })
      expect(res.status).toBe(200)

      const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: member.id, orgId: group.id },
      })
      expect(membership?.nonclinicalScope).toBe(2)
    })

    it('QVR-261-AC5(1)&(2): re-keys grants/memberships on Network -> PG and fail-closed off on PG -> Network', async () => {
      const { operator } = await setupOperator()
      const net = await makeOrg(`AC5 Net ${generateSlug()}`, NETWORK_TYPE, false, true)
      const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
      await grantRepo.update(
        { orgId: net.id, roleKey: 'org_user', featureKey: 'vcp.planner' },
        { enabled: false },
      )
      await grantRepo.update(
        { orgId: net.id, roleKey: 'org_user', featureKey: 'operational.facilities.manage' },
        { enabled: true },
      )

      const activeNonAdmin = await makeUser(net, { isAdmin: false, isProvider: false })
      await makeMembership(activeNonAdmin.id, net.id, { isAdmin: false, isProvider: false })
      const deadNonAdmin = await makeUser(net, { isAdmin: false, isProvider: false })
      await makeMembership(deadNonAdmin.id, net.id, {
        isAdmin: false,
        isProvider: false,
        deactivatedAt: new Date('2025-03-01T00:00:00.000Z'),
      })

      let current: SessionState | undefined = { userId: activeNonAdmin.id }
      const app = makeTestApp(() => current)
      const preFa = await request(app).get('/api/me/feature-access')
      expect(preFa.status).toBe(200)
      const preFeatures = [...(preFa.body.features as string[])].sort()
      expect(preFeatures).toContain('operational.facilities.manage')
      expect(preFeatures).not.toContain('vcp.planner')

      // (1) Flip Network -> Practice Group.
      current = { userId: operator.id }
      const flipOn = await request(app)
        .patch(`/api/orgs/${net.slug}`)
        .send({ isPracticeGroup: true })
      expect(flipOn.status).toBe(200)

      const onGrants = await grantRepo.find({ where: { orgId: net.id } })
      expect(onGrants.some((g) => g.roleKey === 'org_admin' || g.roleKey === 'org_user')).toBe(
        false,
      )
      expect(
        onGrants.find((g) => g.roleKey === 'practice_provider' && g.featureKey === 'vcp.planner')
          ?.enabled,
      ).toBe(false)
      expect(
        onGrants.find(
          (g) =>
            g.roleKey === 'practice_provider' && g.featureKey === 'operational.facilities.manage',
        )?.enabled,
      ).toBe(false)

      // Active & deactivated non-admins + user mirror set to Provider.
      const mActive = await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
        userId: activeNonAdmin.id,
        orgId: net.id,
      })
      const mDead = await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
        userId: deadNonAdmin.id,
        orgId: net.id,
      })
      const uActive = await AppDataSource.getRepository(User).findOneByOrFail({
        id: activeNonAdmin.id,
      })
      expect(mActive.isProvider).toBe(true)
      expect(mDead.isProvider).toBe(true)
      expect(uActive.isProvider).toBe(true)

      current = { userId: activeNonAdmin.id }
      const postOnMe = await request(app).get('/api/_test/principal')
      expect(postOnMe.body.roleKeys).toEqual(['practice_provider'])
      const postOnFa = await request(app).get('/api/me/feature-access')
      expect([...(postOnFa.body.features as string[])].sort()).toEqual(
        preFeatures.filter(
          (k) => k !== 'operational.facilities.manage' && k !== 'operational.equipment.manage',
        ),
      )

      const onAudits = await AppDataSource.getRepository(AuditLog).find({
        where: { resourceId: net.id },
        order: { id: 'DESC' },
      })
      const orgUpdatedOn = onAudits.find((a) => a.action === 'ORG_UPDATED')
      expect(orgUpdatedOn?.details?.providerFlagsSet).toBe(2)
      expect(Number(orgUpdatedOn?.details?.grantCellsRekeyed)).toBeGreaterThan(0)
      expect(onAudits.some((a) => a.action === 'FEATURE_OVERRIDE_UPDATED')).toBe(true)

      // Diverge Provider vs PCC before flipping off: enable vcp.planner ONLY on practice_provider.
      await grantRepo.update(
        { orgId: net.id, roleKey: 'practice_provider', featureKey: 'vcp.planner' },
        { enabled: true },
      )
      await grantRepo.update(
        { orgId: net.id, roleKey: 'practice_pcc', featureKey: 'vcp.planner' },
        { enabled: false },
      )

      // (2) Flip back PG -> regular Network (fail-closed off re-key).
      current = { userId: operator.id }
      const flipOff = await request(app)
        .patch(`/api/orgs/${net.slug}`)
        .send({ isPracticeGroup: false })
      expect(flipOff.status).toBe(200)

      const offGrants = await grantRepo.find({ where: { orgId: net.id } })
      expect(
        offGrants.some(
          (g) =>
            g.roleKey === 'practice_manager' ||
            g.roleKey === 'practice_provider' ||
            g.roleKey === 'practice_pcc',
        ),
      ).toBe(false)
      expect(
        offGrants.find((g) => g.roleKey === 'org_user' && g.featureKey === 'vcp.planner')?.enabled,
      ).toBe(false)

      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: activeNonAdmin.id,
            orgId: net.id,
          })
        ).isProvider,
      ).toBe(false)
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: deadNonAdmin.id,
            orgId: net.id,
          })
        ).isProvider,
      ).toBe(false)
      expect(
        (await AppDataSource.getRepository(User).findOneByOrFail({ id: activeNonAdmin.id }))
          .isProvider,
      ).toBe(false)
    })

    it('QVR-261-AC5(3)&(4): PG -> Support Service/Investor runs off re-key; PG -> aud_practice leaves practice_* grants & Provider unchanged', async () => {
      const { operator } = await setupOperator()
      const clientPractice = await makeOrg(`AC5 BA Client ${generateSlug()}`, AUD_PRACTICE_TYPE)

      const pgToSupport = await makeOrg(`AC5 PG2Sup ${generateSlug()}`, NETWORK_TYPE, true, true)
      await attachSupportClientBa(pgToSupport.id, clientPractice.id)
      const supMember = await makeUser(pgToSupport, { isAdmin: false, isProvider: true })
      await makeMembership(supMember.id, pgToSupport.id, { isAdmin: false, isProvider: true })

      const pgToInvestor = await makeOrg(`AC5 PG2Inv ${generateSlug()}`, NETWORK_TYPE, true, true)
      const invMember = await makeUser(pgToInvestor, { isAdmin: false, isProvider: true })
      await makeMembership(invMember.id, pgToInvestor.id, { isAdmin: false, isProvider: true })

      const pgToPractice = await makeOrg(`AC5 PG2Prac ${generateSlug()}`, NETWORK_TYPE, true, true)
      const pracMember = await makeUser(pgToPractice, { isAdmin: false, isProvider: true })
      await makeMembership(pracMember.id, pgToPractice.id, { isAdmin: false, isProvider: true })

      let current: SessionState | undefined = { userId: operator.id }
      const app = makeTestApp(() => current)

      // (3a) PG -> Support Service runs off re-key.
      const rSup = await request(app)
        .patch(`/api/orgs/${pgToSupport.slug}`)
        .send({ type: SUPPORT_TYPE, isPracticeGroup: false })
      expect(rSup.status).toBe(200)
      const supGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: pgToSupport.id },
      })
      expect(supGrants.some((g) => g.roleKey === 'org_user')).toBe(true)
      expect(supGrants.some((g) => g.roleKey === 'practice_provider')).toBe(false)
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: supMember.id,
            orgId: pgToSupport.id,
          })
        ).isProvider,
      ).toBe(false)
      current = { userId: supMember.id }
      expect((await request(app).get('/api/_test/principal')).body.roleKeys).toEqual(['org_user'])

      // (3b) PG -> Investor runs off re-key.
      current = { userId: operator.id }
      const rInv = await request(app)
        .patch(`/api/orgs/${pgToInvestor.slug}`)
        .send({ type: INVESTOR_TYPE, isPracticeGroup: false })
      expect(rInv.status).toBe(200)
      const invGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: pgToInvestor.id },
      })
      expect(invGrants.some((g) => g.roleKey === 'org_user')).toBe(true)
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: invMember.id,
            orgId: pgToInvestor.id,
          })
        ).isProvider,
      ).toBe(false)

      // (4) PG -> aud_practice (Q-3): stays in practice-role family -> grants & Provider untouched.
      const rPrac = await request(app)
        .patch(`/api/orgs/${pgToPractice.slug}`)
        .send({ type: AUD_PRACTICE_TYPE, isPracticeGroup: false })
      expect(rPrac.status).toBe(200)
      const pracGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: pgToPractice.id },
      })
      expect(pracGrants.some((g) => g.roleKey === 'practice_provider')).toBe(true)
      expect(pracGrants.some((g) => g.roleKey === 'org_admin' || g.roleKey === 'org_user')).toBe(
        false,
      )
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: pracMember.id,
            orgId: pgToPractice.id,
          })
        ).isProvider,
      ).toBe(true)
      expect(
        (await AppDataSource.getRepository(User).findOneByOrFail({ id: pracMember.id })).isProvider,
      ).toBe(true)
    })

    it('QVR-261-AC5(5),(6) & Blackhat optional: plain practice <-> Support Service and plain practice -> PG do not re-key or touch Provider flags', async () => {
      const { operator } = await setupOperator()
      const clientPractice = await makeOrg(`AC5 BA Client2 ${generateSlug()}`, AUD_PRACTICE_TYPE)
      const app = makeTestApp(() => ({ userId: operator.id }))
      const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
      const auditRepo = AppDataSource.getRepository(AuditLog)

      // (5) Plain aud_practice -> Support Service (RD261P2-1): no re-key, no FEATURE_OVERRIDE_UPDATED, Provider untouched.
      const plainPrac = await makeOrg(
        `AC5 Plain2Sup ${generateSlug()}`,
        AUD_PRACTICE_TYPE,
        false,
        true,
      )
      await attachSupportClientBa(plainPrac.id, clientPractice.id)
      const plainProv = await makeUser(plainPrac, { isAdmin: false, isProvider: true })
      await makeMembership(plainProv.id, plainPrac.id, { isAdmin: false, isProvider: true })

      const r5 = await request(app)
        .patch(`/api/orgs/${plainPrac.slug}`)
        .send({ type: SUPPORT_TYPE })
      expect(r5.status).toBe(200)
      const g5 = await grantRepo.find({ where: { orgId: plainPrac.id } })
      expect(g5.some((g) => g.roleKey === 'practice_provider')).toBe(true)
      expect(g5.some((g) => g.roleKey === 'org_user')).toBe(false)
      expect(
        await auditRepo.count({
          where: { action: 'FEATURE_OVERRIDE_UPDATED', resourceId: plainPrac.id },
        }),
      ).toBe(0)
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: plainProv.id,
            orgId: plainPrac.id,
          })
        ).isProvider,
      ).toBe(true)
      expect(
        (await AppDataSource.getRepository(User).findOneByOrFail({ id: plainProv.id })).isProvider,
      ).toBe(true)

      // (6) Support Service -> plain aud_practice (RD261P2-1): no re-key, no FEATURE_OVERRIDE_UPDATED, non-admin NOT set to Provider.
      const sup = await makeOrg(`AC5 Sup2Plain ${generateSlug()}`, SUPPORT_TYPE, false, true)
      const supUser = await makeUser(sup, { isAdmin: false, isProvider: false })
      await makeMembership(supUser.id, sup.id, { isAdmin: false, isProvider: false })

      const r6 = await request(app).patch(`/api/orgs/${sup.slug}`).send({ type: AUD_PRACTICE_TYPE })
      expect(r6.status).toBe(200)
      const g6 = await grantRepo.find({ where: { orgId: sup.id } })
      expect(g6.some((g) => g.roleKey === 'org_user')).toBe(true)
      expect(g6.some((g) => g.roleKey === 'practice_provider')).toBe(false)
      expect(
        await auditRepo.count({
          where: { action: 'FEATURE_OVERRIDE_UPDATED', resourceId: sup.id },
        }),
      ).toBe(0)
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: supUser.id,
            orgId: sup.id,
          })
        ).isProvider,
      ).toBe(false)
      expect(
        (await AppDataSource.getRepository(User).findOneByOrFail({ id: supUser.id })).isProvider,
      ).toBe(false)

      // Blackhat dd574485 optional: plain aud_practice -> practice group leaves grants & flags unchanged and writes no re-key audit row.
      const pracToPg = await makeOrg(
        `AC5 Plain2PG ${generateSlug()}`,
        AUD_PRACTICE_TYPE,
        false,
        true,
      )
      const pracPcc = await makeUser(pracToPg, { isAdmin: false, isProvider: false })
      await makeMembership(pracPcc.id, pracToPg.id, { isAdmin: false, isProvider: false })
      const beforeGrants = (await grantRepo.find({ where: { orgId: pracToPg.id } }))
        .map((g) => `${g.roleKey}:${g.featureKey}:${g.enabled}`)
        .sort()

      const rOpt = await request(app)
        .patch(`/api/orgs/${pracToPg.slug}`)
        .send({ type: NETWORK_TYPE, isPracticeGroup: true })
      expect(rOpt.status).toBe(200)
      const afterGrants = (await grantRepo.find({ where: { orgId: pracToPg.id } }))
        .map((g) => `${g.roleKey}:${g.featureKey}:${g.enabled}`)
        .sort()
      expect(afterGrants).toEqual(beforeGrants)
      expect(
        await auditRepo.count({
          where: { action: 'FEATURE_OVERRIDE_UPDATED', resourceId: pracToPg.id },
        }),
      ).toBe(0)
      expect(
        (
          await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
            userId: pracPcc.id,
            orgId: pracToPg.id,
          })
        ).isProvider,
      ).toBe(false)
    })

    it('QVR-261-BH261P1: rejects changing a customer org to platform (type = 0) with 403 and leaves org/grants/memberships untouched', async () => {
      const { operator } = await setupOperator()
      const pg = await makeOrg(`BH261P1 PG ${generateSlug()}`, NETWORK_TYPE, true, true)
      const member = await makeUser(pg, { isAdmin: false, isProvider: true })
      await makeMembership(member.id, pg.id, { isAdmin: false, isProvider: true })

      const app = makeTestApp(() => ({ userId: operator.id }))
      const res = await request(app)
        .patch(`/api/orgs/${pg.slug}`)
        .send({ type: PLATFORM_TYPE, isPracticeGroup: false })
      expect(res.status).toBe(403)
      expect(res.body.type).toBe(PROBLEM_TYPES.forbidden)
      expect(res.body.detail).toBe('Organizations cannot be changed to the platform type.')

      const reloaded = await AppDataSource.getRepository(Org).findOneByOrFail({ id: pg.id })
      expect(reloaded.type).toBe(NETWORK_TYPE)
      expect(reloaded.isPracticeGroup).toBe(true)
      const grants = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: pg.id },
      })
      expect(grants.some((g) => g.roleKey === 'practice_provider')).toBe(true)
      const membership = await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
        userId: member.id,
        orgId: pg.id,
      })
      expect(membership.isProvider).toBe(true)
    })
  },
)
