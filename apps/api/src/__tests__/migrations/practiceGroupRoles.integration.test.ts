import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  FEATURES,
  ORG_TYPE_BY_KEY,
  generateSlug,
  personAssignmentFor,
  type FeatureKey,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import {
  PRACTICE_GROUP_ROLES_BACKFILL_ACTOR,
  PracticeGroupRoles1745645100139,
} from '../../migrations/1745645100139-PracticeGroupRoles'
import {
  attachTestAuthDomain as attachAuthDomain,
  makePracticeGroupTestApp as makeApp,
  saveTestMembership as saveMembership,
  saveTestOrg as saveOrg,
  saveTestUser as saveUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code
const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

async function seedLegacyNetworkGrants(
  orgId: number,
  opts: { disableVcpPlannerForUser?: boolean; invertVcpForCorruptAdmin?: boolean } = {},
): Promise<{ adminEnabled: string[]; userEnabled: string[] }> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  await repo.delete({ orgId })
  const rows: OrgFeatureGrant[] = []
  const adminEnabled: string[] = []
  const userEnabled: string[] = []
  for (const def of FEATURES) {
    // financial.dashboard.practice is gated off for non-practice org types by FeatureAccessResolver.
    const adminOn =
      def.key === 'financial.dashboard.practice'
        ? false
        : opts.invertVcpForCorruptAdmin && def.key === 'vcp.planner'
          ? false
          : true
    let userOn =
      def.key === 'vcp.planner'
        ? !opts.disableVcpPlannerForUser
        : def.key === 'operational.facilities.manage' ||
          def.key === 'operational.equipment.manage' ||
          def.key === 'cdr.clinical-review.read' ||
          def.key === 'financial.dashboard.portfolio'
    if (opts.invertVcpForCorruptAdmin && def.key === 'vcp.planner') {
      userOn = true
    }
    if (adminOn) adminEnabled.push(def.key)
    if (userOn) userEnabled.push(def.key)
    rows.push(
      repo.create({ orgId, roleKey: 'org_admin', featureKey: def.key, enabled: adminOn }),
      repo.create({ orgId, roleKey: 'org_user', featureKey: def.key, enabled: userOn }),
    )
  }
  await repo.save(rows)
  return { adminEnabled: adminEnabled.sort(), userEnabled: userEnabled.sort() }
}

async function runMigrationInTx(): Promise<void> {
  const qr = AppDataSource.createQueryRunner()
  await qr.connect()
  await qr.startTransaction()
  try {
    await new PracticeGroupRoles1745645100139().up(qr)
    await qr.commitTransaction()
  } catch (err) {
    await qr.rollbackTransaction()
    throw err
  } finally {
    await qr.release()
  }
}

describeOrSkip('QVR-261-AC2: PracticeGroupRoles1745645100139 rollout migration', () => {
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

  it('re-keys active & deactivated practice groups, preserves overrides, updates mirrors & both Q-4 reactivation paths, and writes audit rows', async () => {
    const platform = await saveOrg(`AC2 Platform ${generateSlug()}`, PLATFORM_TYPE, false)
    const operator = await saveUser(platform, { isAdmin: true, isProvider: false })
    await saveMembership(operator.id, platform.id, { isAdmin: true, isProvider: false })

    // Snapshot & restore feature_default around Step 1 verification so later tests keep seeded defaults.
    const fdRepo = AppDataSource.getRepository(FeatureDefault)
    const originalDefaults = await fdRepo.find()
    try {
      await fdRepo.delete({ orgType: NETWORK_TYPE })
      await fdRepo.save([
        fdRepo.create({
          orgType: NETWORK_TYPE,
          roleKey: 'org_admin',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        }),
        fdRepo.create({
          orgType: NETWORK_TYPE,
          roleKey: 'org_user',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        }),
        fdRepo.create({
          orgType: NETWORK_TYPE,
          roleKey: 'org_user',
          featureKey: 'vcp.planner',
          enabled: true,
        }),
      ])

      const activePg = await saveOrg(`AC2 Active PG ${generateSlug()}`, NETWORK_TYPE, true)
      const secondPg = await saveOrg(`AC2 Second PG ${generateSlug()}`, NETWORK_TYPE, true)
      const testDomain = `ac2-${generateSlug()}.test.example`
      await attachAuthDomain(testDomain, activePg, [activePg, secondPg])
      const deactivatedPg = await saveOrg(
        `AC2 Dead PG ${generateSlug()}`,
        NETWORK_TYPE,
        true,
        new Date('2025-01-01T00:00:00.000Z'),
      )
      const { adminEnabled, userEnabled } = await seedLegacyNetworkGrants(activePg.id, {
        disableVcpPlannerForUser: true,
      })
      await seedLegacyNetworkGrants(secondPg.id)
      await AppDataSource.getRepository(OrgFeatureGrant).delete({ orgId: deactivatedPg.id })

      const adminUser = await saveUser(activePg, {
        isAdmin: true,
        isProvider: false,
        domain: testDomain,
      })
      await saveMembership(adminUser.id, activePg.id, { isAdmin: true, isProvider: false })

      const activeMember = await saveUser(activePg, {
        isAdmin: false,
        isProvider: false,
        domain: testDomain,
      })
      await saveMembership(activeMember.id, activePg.id, { isAdmin: false, isProvider: false })

      const deactivatedMember = await saveUser(activePg, { isAdmin: false, isProvider: false })
      await saveMembership(deactivatedMember.id, activePg.id, {
        isAdmin: false,
        isProvider: false,
        deactivatedAt: new Date('2025-02-01T00:00:00.000Z'),
      })

      const deadPgMember = await saveUser(deactivatedPg, { isAdmin: false, isProvider: false })
      await saveMembership(deadPgMember.id, deactivatedPg.id, {
        isAdmin: false,
        isProvider: false,
        deactivatedAt: new Date('2025-02-01T00:00:00.000Z'),
      })

      const membershipUpdatedBefore = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'MEMBERSHIP_UPDATED' },
      })
      const backfillBefore = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'PRACTICE_GROUP_ROLES_BACKFILL' },
      })

      await runMigrationInTx()

      // Step 1 stored feature_default rows copied with IWMS off on non-admins.
      const pgDefaults = await fdRepo.find({ where: { orgType: NETWORK_TYPE } })
      expect(
        pgDefaults.find(
          (r) =>
            r.roleKey === 'practice_manager' && r.featureKey === 'operational.facilities.manage',
        )?.enabled,
      ).toBe(true)
      expect(
        pgDefaults.find(
          (r) =>
            r.roleKey === 'practice_provider' && r.featureKey === 'operational.facilities.manage',
        )?.enabled,
      ).toBe(false)
      expect(
        pgDefaults.find(
          (r) => r.roleKey === 'practice_pcc' && r.featureKey === 'operational.facilities.manage',
        )?.enabled,
      ).toBe(false)
      expect(
        pgDefaults.find((r) => r.roleKey === 'practice_provider' && r.featureKey === 'vcp.planner')
          ?.enabled,
      ).toBe(true)

      let currentSession: SessionState | undefined
      const app = makeApp(() => currentSession)

      // (1) & (3) Admin derives ['practice_manager'] with exact pre-migration feature set.
      currentSession = { userId: adminUser.id }
      const adminPrincipal = await request(app).get('/api/_test/principal')
      expect(adminPrincipal.status).toBe(200)
      expect(adminPrincipal.body.roleKeys).toEqual(['practice_manager'])
      const adminFa = await request(app).get('/api/me/feature-access')
      expect(adminFa.status).toBe(200)
      expect([...(adminFa.body.features as string[])].sort()).toEqual(
        adminEnabled
          .filter((key) => !personAssignmentFor(key as FeatureKey, NETWORK_TYPE, true).required)
          .sort(),
      )

      // (1) & (3) Active non-admin derives ['practice_provider'], mirror updated, IWMS stripped.
      const reloadedActiveUser = await AppDataSource.getRepository(User).findOneByOrFail({
        id: activeMember.id,
      })
      expect(reloadedActiveUser.isProvider).toBe(true)
      currentSession = { userId: activeMember.id }
      const memberPrincipal = await request(app).get('/api/_test/principal')
      expect(memberPrincipal.status).toBe(200)
      expect(memberPrincipal.body.roleKeys).toEqual(['practice_provider'])
      const memberFa = await request(app).get('/api/me/feature-access')
      expect(memberFa.status).toBe(200)
      const expectedNonAdmin = userEnabled
        .filter(
          (k) => k !== 'operational.facilities.manage' && k !== 'operational.equipment.manage',
        )
        .filter((key) => !personAssignmentFor(key as FeatureKey, NETWORK_TYPE, true).required)
        .sort()
      expect([...(memberFa.body.features as string[])].sort()).toEqual(expectedNonAdmin)

      // (2a) Q-4 reactivation path 1: clearing only deactivated_at yields ['practice_provider'].
      await AppDataSource.getRepository(UserOrgMembership).update(
        { userId: deactivatedMember.id, orgId: activePg.id },
        { deactivatedAt: null },
      )
      currentSession = { userId: deactivatedMember.id }
      const reactivatedPrincipal = await request(app).get('/api/_test/principal')
      expect(reactivatedPrincipal.status).toBe(200)
      expect(reactivatedPrincipal.body.roleKeys).toEqual(['practice_provider'])

      // (2b) Q-4 reactivation path 2: moving migrated user (user.is_provider = 1) via PUT /home-org carries Provider.
      currentSession = { userId: operator.id }
      const homeMove = await request(app)
        .put(`/api/users/${activeMember.slug}/home-org`)
        .send({ orgSlug: secondPg.slug })
      expect(homeMove.status).toBe(200)
      expect(homeMove.body.isProvider).toBe(true)
      currentSession = { userId: activeMember.id }
      const movedPrincipal = await request(app).get('/api/_test/principal')
      expect(movedPrincipal.status).toBe(200)
      expect(movedPrincipal.body.roleKeys).toEqual(['practice_provider'])

      // (4) Overrides grid shows vcp.planner off for both Provider & PCC; zero org_admin/org_user rows remain.
      currentSession = { userId: operator.id }
      const overridesRes = await request(app).get(
        `/api/orgs/${activePg.slug}/feature-access/overrides`,
      )
      expect(overridesRes.status).toBe(200)
      const grants: Array<{ roleKey: string; featureKey: string; enabled: boolean }> =
        overridesRes.body.featureOverrides
      expect(
        grants.find((g) => g.roleKey === 'practice_provider' && g.featureKey === 'vcp.planner')
          ?.enabled,
      ).toBe(false)
      expect(
        grants.find((g) => g.roleKey === 'practice_pcc' && g.featureKey === 'vcp.planner')?.enabled,
      ).toBe(false)

      const dbGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: activePg.id },
      })
      expect(dbGrants.some((g) => g.roleKey === 'org_admin' || g.roleKey === 'org_user')).toBe(
        false,
      )

      // Deactivated PG with 0 grants handled cleanly and its deactivated member set to Provider.
      const deadGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
        where: { orgId: deactivatedPg.id },
      })
      expect(deadGrants).toHaveLength(0)
      const deadMembership = await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
        userId: deadPgMember.id,
        orgId: deactivatedPg.id,
      })
      expect(deadMembership.isProvider).toBe(true)

      // (5) Audit rows: per-org FEATURE_OVERRIDE_UPDATED + 1 PRACTICE_GROUP_ROLES_BACKFILL + zero MEMBERSHIP_UPDATED.
      const overrideAudits = await AppDataSource.getRepository(AuditLog).find({
        where: { action: 'FEATURE_OVERRIDE_UPDATED', resourceId: activePg.id },
        order: { id: 'DESC' },
      })
      expect(overrideAudits.length).toBeGreaterThanOrEqual(1)
      expect(overrideAudits[0].actorUserId).toBeNull()
      expect(overrideAudits[0].details?.systemActor).toBe(PRACTICE_GROUP_ROLES_BACKFILL_ACTOR)
      const fc = overrideAudits[0].details?.featureChanges as
        | { added?: unknown[]; removed?: unknown[] }
        | undefined
      expect(Array.isArray(fc?.added)).toBe(true)
      expect(Array.isArray(fc?.removed)).toBe(true)
      expect((fc?.added?.length ?? 0) > 0).toBe(true)
      expect((fc?.removed?.length ?? 0) > 0).toBe(true)

      const backfillAudits = await AppDataSource.getRepository(AuditLog).find({
        where: { action: 'PRACTICE_GROUP_ROLES_BACKFILL' },
        order: { id: 'DESC' },
      })
      expect(backfillAudits.length).toBe(backfillBefore + 1)
      expect(backfillAudits[0].actorUserId).toBeNull()
      expect(backfillAudits[0].details?.systemActor).toBe(PRACTICE_GROUP_ROLES_BACKFILL_ACTOR)
      expect(Number(backfillAudits[0].details?.orgsRekeyed)).toBeGreaterThanOrEqual(2)
      expect(Number(backfillAudits[0].details?.membershipsSetToProvider)).toBeGreaterThanOrEqual(3)
      expect(Number(backfillAudits[0].details?.membershipsLostIwms)).toBeGreaterThanOrEqual(1)

      const membershipUpdatedAfter = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'MEMBERSHIP_UPDATED' },
      })
      expect(membershipUpdatedAfter).toBe(membershipUpdatedBefore)
    } finally {
      await fdRepo.clear()
      if (originalDefaults.length > 0) {
        await fdRepo.save(
          originalDefaults.map((r) =>
            fdRepo.create({
              orgType: r.orgType,
              roleKey: r.roleKey,
              featureKey: r.featureKey,
              enabled: r.enabled,
            }),
          ),
        )
      }
    }
  })

  it('writes PRACTICE_GROUP_ROLES_BACKFILL with zero counts when a platform org exists and zero practice groups exist (Q-5)', async () => {
    await saveOrg(`AC2 Zero Platform ${generateSlug()}`, PLATFORM_TYPE, false)

    const qr = AppDataSource.createQueryRunner()
    await qr.connect()
    await qr.startTransaction()
    try {
      await qr.query('UPDATE `org` SET `is_practice_group` = 0 WHERE `is_practice_group` = 1')
      const beforeRows = (await qr.query(
        `SELECT COUNT(*) AS cnt FROM \`audit_log\` WHERE \`action\` = 'PRACTICE_GROUP_ROLES_BACKFILL'`,
      )) as Array<{ cnt: number | string }>
      const beforeCount = Number(beforeRows[0]?.cnt ?? 0)

      await new PracticeGroupRoles1745645100139().up(qr)
      await new PracticeGroupRoles1745645100139().down(qr)

      const afterRows = (await qr.query(
        `SELECT \`details\` FROM \`audit_log\`
         WHERE \`action\` = 'PRACTICE_GROUP_ROLES_BACKFILL'
         ORDER BY \`id\` DESC LIMIT 1`,
      )) as Array<{ details: string | Record<string, unknown> }>
      const afterCountRows = (await qr.query(
        `SELECT COUNT(*) AS cnt FROM \`audit_log\` WHERE \`action\` = 'PRACTICE_GROUP_ROLES_BACKFILL'`,
      )) as Array<{ cnt: number | string }>
      expect(Number(afterCountRows[0]?.cnt ?? 0)).toBe(beforeCount + 1)

      const rawDetails = afterRows[0].details
      const details =
        typeof rawDetails === 'string'
          ? (JSON.parse(rawDetails) as Record<string, unknown>)
          : rawDetails
      expect(details).toEqual({
        systemActor: PRACTICE_GROUP_ROLES_BACKFILL_ACTOR,
        orgsRekeyed: 0,
        membershipsSetToProvider: 0,
        membershipsLostIwms: 0,
      })
    } finally {
      await qr.rollbackTransaction()
      await qr.release()
    }
  })

  it('rejects and rolls back when a non-IWMS feature diff occurs during rollout (negative/rollback case)', async () => {
    await saveOrg(`AC2 Rollback Platform ${generateSlug()}`, PLATFORM_TYPE, false)
    const corruptPg = await saveOrg(`AC2 Corrupt PG ${generateSlug()}`, NETWORK_TYPE, true)
    await seedLegacyNetworkGrants(corruptPg.id, { invertVcpForCorruptAdmin: true })
    // Corrupt pre-migration row: isAdmin=true AND isProvider=true while org_user has vcp.planner=true and org_admin has false.
    const corruptUser = await saveUser(corruptPg, { isAdmin: true, isProvider: true })
    await saveMembership(corruptUser.id, corruptPg.id, { isAdmin: true, isProvider: true })

    await expect(runMigrationInTx()).rejects.toThrow(/unexpected feature grant differences/i)

    // Rollback verified: legacy org_admin/org_user rows intact and zero practice_* rows written.
    const remainingGrants = await AppDataSource.getRepository(OrgFeatureGrant).find({
      where: { orgId: corruptPg.id },
    })
    expect(remainingGrants.some((g) => g.roleKey === 'org_admin')).toBe(true)
    expect(remainingGrants.some((g) => g.roleKey === 'practice_manager')).toBe(false)

    // Clean up corrupt org so subsequent tests on this DB aren't tripped by it.
    await AppDataSource.getRepository(OrgFeatureGrant).delete({ orgId: corruptPg.id })
    await AppDataSource.getRepository(UserOrgMembership).delete({ orgId: corruptPg.id })
    await AppDataSource.getRepository(Org).update({ id: corruptPg.id }, { isPracticeGroup: false })
  })

  it('omits summary audit when no platform org and zero practice groups exist, and rejects when a practice group exists without a platform org', async () => {
    const qr = AppDataSource.createQueryRunner()
    await qr.connect()
    await qr.startTransaction()
    try {
      await qr.query('UPDATE `org` SET `type` = 2 WHERE `type` = 0')
      await qr.query('UPDATE `org` SET `is_practice_group` = 0 WHERE `is_practice_group` = 1')
      const beforeRows = (await qr.query(
        `SELECT COUNT(*) AS cnt FROM \`audit_log\` WHERE \`action\` = 'PRACTICE_GROUP_ROLES_BACKFILL'`,
      )) as Array<{ cnt: number | string }>
      await new PracticeGroupRoles1745645100139().up(qr)
      const afterRows = (await qr.query(
        `SELECT COUNT(*) AS cnt FROM \`audit_log\` WHERE \`action\` = 'PRACTICE_GROUP_ROLES_BACKFILL'`,
      )) as Array<{ cnt: number | string }>
      expect(Number(afterRows[0]?.cnt ?? 0)).toBe(Number(beforeRows[0]?.cnt ?? 0))

      const pgSlug = generateSlug()
      await qr.query(
        `INSERT INTO \`org\` (\`slug\`, \`name\`, \`type\`, \`is_practice_group\`) VALUES (?, ?, 1, 1)`,
        [pgSlug, `No-Platform PG ${pgSlug}`],
      )
      await expect(new PracticeGroupRoles1745645100139().up(qr)).rejects.toThrow(
        /requires a platform org/i,
      )
    } finally {
      await qr.rollbackTransaction()
      await qr.release()
    }
  })
})
