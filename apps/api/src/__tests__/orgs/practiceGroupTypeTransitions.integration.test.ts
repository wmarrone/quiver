import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import {
  attachSupportClientBa,
  createOrgWithMaterializedGrants,
  makePracticeGroupTestApp,
  saveTestMembership,
  saveTestOrg,
  saveTestUser,
  setupTestPlatformOperator,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code
const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code

describeOrSkip(
  'QVR-261-AC5(3)-(6) & BH261P-1: practice-group org type transitions (set QUIVER_INTEGRATION_DB=1)',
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

    it('QVR-261-AC5(3)&(4): PG -> Support Service/Investor runs off re-key; PG -> aud_practice leaves practice_* grants & Provider unchanged', async () => {
      const { operator } = await setupTestPlatformOperator('PG Transition Platform')
      const clientPractice = await saveTestOrg(
        `AC5 BA Client ${generateSlug()}`,
        AUD_PRACTICE_TYPE,
        false,
      )

      const pgToSupport = await createOrgWithMaterializedGrants(
        `AC5 PG2Sup ${generateSlug()}`,
        NETWORK_TYPE,
        true,
      )
      await attachSupportClientBa(pgToSupport.id, clientPractice.id)
      const supMember = await saveTestUser(pgToSupport, {
        isAdmin: false,
        isProvider: true,
        prefix: 'pgtr',
      })
      await saveTestMembership(supMember.id, pgToSupport.id, { isAdmin: false, isProvider: true })

      const pgToInvestor = await createOrgWithMaterializedGrants(
        `AC5 PG2Inv ${generateSlug()}`,
        NETWORK_TYPE,
        true,
      )
      const invMember = await saveTestUser(pgToInvestor, {
        isAdmin: false,
        isProvider: true,
        prefix: 'pgtr',
      })
      await saveTestMembership(invMember.id, pgToInvestor.id, { isAdmin: false, isProvider: true })

      const pgToPractice = await createOrgWithMaterializedGrants(
        `AC5 PG2Prac ${generateSlug()}`,
        NETWORK_TYPE,
        true,
      )
      const pracMember = await saveTestUser(pgToPractice, {
        isAdmin: false,
        isProvider: true,
        prefix: 'pgtr',
      })
      await saveTestMembership(pracMember.id, pgToPractice.id, { isAdmin: false, isProvider: true })

      let current: SessionState | undefined = { userId: operator.id }
      const app = makePracticeGroupTestApp(() => current)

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
      const { operator } = await setupTestPlatformOperator('PG Transition Platform')
      const clientPractice = await saveTestOrg(
        `AC5 BA Client2 ${generateSlug()}`,
        AUD_PRACTICE_TYPE,
        false,
      )
      const app = makePracticeGroupTestApp(() => ({ userId: operator.id }))
      const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
      const auditRepo = AppDataSource.getRepository(AuditLog)

      // (5) Plain aud_practice -> Support Service (RD261P2-1): no re-key, no FEATURE_OVERRIDE_UPDATED, Provider untouched.
      const plainPrac = await createOrgWithMaterializedGrants(
        `AC5 Plain2Sup ${generateSlug()}`,
        AUD_PRACTICE_TYPE,
        false,
      )
      await attachSupportClientBa(plainPrac.id, clientPractice.id)
      const plainProv = await saveTestUser(plainPrac, {
        isAdmin: false,
        isProvider: true,
        prefix: 'pgtr',
      })
      await saveTestMembership(plainProv.id, plainPrac.id, { isAdmin: false, isProvider: true })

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
      const sup = await createOrgWithMaterializedGrants(
        `AC5 Sup2Plain ${generateSlug()}`,
        SUPPORT_TYPE,
        false,
      )
      const supUser = await saveTestUser(sup, { isAdmin: false, isProvider: false, prefix: 'pgtr' })
      await saveTestMembership(supUser.id, sup.id, { isAdmin: false, isProvider: false })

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
      const pracToPg = await createOrgWithMaterializedGrants(
        `AC5 Plain2PG ${generateSlug()}`,
        AUD_PRACTICE_TYPE,
        false,
      )
      const pracPcc = await saveTestUser(pracToPg, {
        isAdmin: false,
        isProvider: false,
        prefix: 'pgtr',
      })
      await saveTestMembership(pracPcc.id, pracToPg.id, { isAdmin: false, isProvider: false })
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
      const { operator } = await setupTestPlatformOperator('PG Transition Platform')
      const pg = await createOrgWithMaterializedGrants(
        `BH261P1 PG ${generateSlug()}`,
        NETWORK_TYPE,
        true,
      )
      const member = await saveTestUser(pg, { isAdmin: false, isProvider: true, prefix: 'pgtr' })
      await saveTestMembership(member.id, pg.id, { isAdmin: false, isProvider: true })

      const app = makePracticeGroupTestApp(() => ({ userId: operator.id }))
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
