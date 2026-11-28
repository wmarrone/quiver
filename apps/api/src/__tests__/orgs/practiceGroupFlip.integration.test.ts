import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { seedNetworkIwmsAssignments } from '../helpers/seedNetworkFeatureAssignment'
import {
  createOrgWithMaterializedGrants,
  makePracticeGroupTestApp,
  saveTestMembership,
  saveTestUser,
  setupTestPlatformOperator,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

describeOrSkip(
  'practice-group flip backfill & QVR-261-AC5(1)&(2) (set QUIVER_INTEGRATION_DB=1)',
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
      const { operator } = await setupTestPlatformOperator('PG Flip Platform')
      const net = await createOrgWithMaterializedGrants(
        `PG Flip Network ${generateSlug()}`,
        NETWORK_TYPE,
        false,
      )
      const member = await saveTestUser(net, { isAdmin: true, isProvider: false, prefix: 'pgflip' })
      await saveTestMembership(member.id, net.id, {
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: 0,
      })

      const app = makePracticeGroupTestApp(() => ({ userId: operator.id }))
      const res = await request(app).patch(`/api/orgs/${net.slug}`).send({ isPracticeGroup: true })
      expect(res.status).toBe(200)
      expect(res.body.isPracticeGroup).toBe(true)

      const membership = await AppDataSource.getRepository(UserOrgMembership).findOne({
        where: { userId: member.id, orgId: net.id },
      })
      expect(membership?.nonclinicalScope).toBe(1)
    })

    it('blocks turning the flag off while an active group unit exists (AC5 case 7)', async () => {
      const { operator } = await setupTestPlatformOperator('PG Flip Platform')
      const group = await createOrgWithMaterializedGrants(
        `PG Flip Off Group ${generateSlug()}`,
        NETWORK_TYPE,
        true,
      )
      await AppDataSource.getRepository(OperatingUnit).save(
        AppDataSource.getRepository(OperatingUnit).create({
          orgId: group.id,
          name: 'Blocked group unit',
          code: null,
          deactivatedAt: null,
        }),
      )

      const app = makePracticeGroupTestApp(() => ({ userId: operator.id }))
      const res = await request(app)
        .patch(`/api/orgs/${group.slug}`)
        .send({ isPracticeGroup: false })
      expect(res.status).toBe(400)
      expect(String(res.body.detail ?? '')).toMatch(/operating units/i)
    })

    it('is a no-op for memberships when the flag is already on', async () => {
      const { operator } = await setupTestPlatformOperator('PG Flip Platform')
      const group = await createOrgWithMaterializedGrants(
        `PG Flip Noop Group ${generateSlug()}`,
        NETWORK_TYPE,
        true,
      )
      const member = await saveTestUser(group, {
        isAdmin: false,
        isProvider: false,
        prefix: 'pgflip',
      })
      await saveTestMembership(member.id, group.id, {
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 2,
      })

      const app = makePracticeGroupTestApp(() => ({ userId: operator.id }))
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
      const { operator } = await setupTestPlatformOperator('PG Flip Platform')
      const net = await createOrgWithMaterializedGrants(
        `AC5 Net ${generateSlug()}`,
        NETWORK_TYPE,
        false,
      )
      const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
      await grantRepo.update(
        { orgId: net.id, roleKey: 'org_user', featureKey: 'vcp.planner' },
        { enabled: false },
      )
      await grantRepo.update(
        { orgId: net.id, roleKey: 'org_user', featureKey: 'operational.facilities.manage' },
        { enabled: true },
      )

      const activeNonAdmin = await saveTestUser(net, {
        isAdmin: false,
        isProvider: false,
        prefix: 'pgflip',
      })
      await saveTestMembership(activeNonAdmin.id, net.id, { isAdmin: false, isProvider: false })
      const deadNonAdmin = await saveTestUser(net, {
        isAdmin: false,
        isProvider: false,
        prefix: 'pgflip',
      })
      await saveTestMembership(deadNonAdmin.id, net.id, {
        isAdmin: false,
        isProvider: false,
        deactivatedAt: new Date('2025-03-01T00:00:00.000Z'),
      })
      await seedNetworkIwmsAssignments(AppDataSource, activeNonAdmin.id, net.id, [
        'operational.facilities.manage',
      ])

      let current: SessionState | undefined = { userId: activeNonAdmin.id }
      const app = makePracticeGroupTestApp(() => current)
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
  },
)
