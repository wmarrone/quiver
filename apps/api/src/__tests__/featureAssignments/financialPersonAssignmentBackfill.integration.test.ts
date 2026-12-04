import { IsNull } from 'typeorm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import {
  backfillFinancialPersonAssignments,
  FinancialPersonAssignmentBackfill1745645100149,
} from '../../migrations/1745645100149-FinancialPersonAssignmentBackfill'
import {
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
} from '../helpers/practiceGroupTestFixtures'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const AUDIOLOGY = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const SUPPORT = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code

const KEYS = [
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
  'vcp.calculator',
  'vcp.planner',
] as const

describeOrSkip('QVR-281 financial person-assignment backfill', () => {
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

  it('creates only the eligible rows, and a revoke survives down then up', async () => {
    const tag = 'qvr281-mig'
    const network = await createOrgWithMaterializedGrants(`Net ${tag}`, NETWORK, false)
    const group = await createOrgWithMaterializedGrants(`Group ${tag}`, NETWORK, true)
    const audiology = await createOrgWithMaterializedGrants(`Aud ${tag}`, AUDIOLOGY, false)
    const ent = await createOrgWithMaterializedGrants(`Ent ${tag}`, ENT, false)
    const support = await createOrgWithMaterializedGrants(`Support ${tag}`, SUPPORT, false)
    const investor = await createOrgWithMaterializedGrants(`Investor ${tag}`, INVESTOR, false)
    const platform = await createOrgWithMaterializedGrants(`Platform ${tag}`, PLATFORM, false)
    const retired = await createOrgWithMaterializedGrants(`Retired ${tag}`, NETWORK, false)

    const networkAdmin = await member(network.id, true, false, 'na')
    const networkUser = await member(network.id, false, false, 'nu')
    const deactivatedUser = await member(network.id, true, false, 'off')
    await AppDataSource.getRepository(User).update(
      { id: deactivatedUser.id },
      { deactivatedAt: new Date() },
    )
    const deactivatedMembership = await member(network.id, true, false, 'dm')
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: deactivatedMembership.id, orgId: network.id },
      { deactivatedAt: new Date() },
    )
    const retiredAdmin = await member(retired.id, true, false, 'ret')
    await AppDataSource.getRepository(Org).update({ id: retired.id }, { deactivatedAt: new Date() })
    const groupManager = await member(group.id, true, false, 'gm')
    const groupPcc = await member(group.id, false, false, 'gp')
    const practiceManager = await member(audiology.id, true, false, 'pm')
    const entPcc = await member(ent.id, false, false, 'ep')
    const supportAdmin = await member(support.id, true, false, 'sa')
    const investorUser = await member(investor.id, false, false, 'iu')
    const platformAdmin = await member(platform.id, true, false, 'pa')

    const orgIds = [network, group, audiology, ent, support, investor, platform, retired].map(
      (org) => org.id,
    )
    await AppDataSource.getRepository(OrgFeatureGrant)
      .createQueryBuilder()
      .update()
      .set({ enabled: false })
      .where('org_id IN (:...orgIds)', { orgIds })
      .andWhere('feature_key IN (:...keys)', { keys: [...KEYS] })
      .execute()

    await enable(network.id, 'org_admin', [
      'financial.dashboard.portfolio',
      'financial.dashboard.practice',
      'vcp.calculator',
      'vcp.planner',
    ])
    await enable(network.id, 'org_user', ['vcp.calculator'])
    await enable(group.id, 'practice_manager', ['financial.dashboard.portfolio', 'vcp.calculator'])
    await enable(group.id, 'practice_pcc', ['vcp.planner'])
    await enable(audiology.id, 'practice_manager', [
      'financial.dashboard.practice',
      'vcp.calculator',
    ])
    await enable(ent.id, 'practice_pcc', ['financial.dashboard.practice', 'vcp.planner'])
    await enable(support.id, 'org_admin', ['financial.dashboard.portfolio'])
    await enable(investor.id, 'org_user', ['financial.dashboard.portfolio', 'vcp.calculator'])
    await enable(platform.id, 'platform_admin', ['vcp.calculator', 'financial.dashboard.portfolio'])
    await enable(retired.id, 'org_admin', ['vcp.calculator'])

    const auditBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'FINANCIAL_PERSON_ASSIGNMENT_BACKFILL' },
    })
    const first = await runBackfill()
    expect(first.rowsCreated).toBeGreaterThan(0)
    const auditAfter = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'FINANCIAL_PERSON_ASSIGNMENT_BACKFILL' },
    })
    expect(auditAfter).toBe(auditBefore + 1)

    await expectKeys(networkAdmin.id, network.id, [
      'financial.dashboard.portfolio',
      'vcp.calculator',
      'vcp.planner',
    ])
    await expectKeys(networkUser.id, network.id, ['vcp.calculator'])
    await expectKeys(deactivatedUser.id, network.id, [])
    await expectKeys(deactivatedMembership.id, network.id, [])
    await expectKeys(retiredAdmin.id, retired.id, [])
    await expectKeys(groupManager.id, group.id, ['financial.dashboard.portfolio', 'vcp.calculator'])
    await expectKeys(groupPcc.id, group.id, ['vcp.planner'])
    await expectKeys(practiceManager.id, audiology.id, [
      'financial.dashboard.practice',
      'vcp.calculator',
    ])
    await expectKeys(entPcc.id, ent.id, ['financial.dashboard.practice', 'vcp.planner'])
    await expectKeys(supportAdmin.id, support.id, ['financial.dashboard.portfolio'])
    await expectKeys(investorUser.id, investor.id, [
      'financial.dashboard.portfolio',
      'vcp.calculator',
    ])
    await expectKeys(platformAdmin.id, platform.id, ['vcp.calculator'])

    const held = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
      userId: networkAdmin.id,
      orgId: network.id,
      featureKey: 'vcp.planner',
      revokedAt: IsNull(),
    })
    held.revokedAt = new Date()
    held.revokedVia = 'web'
    await AppDataSource.getRepository(UserFeatureAssignment).save(held)

    const migration = new FinancialPersonAssignmentBackfill1745645100149()
    const qr = AppDataSource.createQueryRunner()
    try {
      await migration.down(qr)
      const stillRevoked = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail(
        {
          id: held.id,
        },
      )
      expect(stillRevoked.revokedAt).not.toBeNull()
      const untouchedGone = await AppDataSource.getRepository(UserFeatureAssignment).count({
        where: {
          userId: networkAdmin.id,
          orgId: network.id,
          featureKey: 'vcp.calculator',
          revokedAt: IsNull(),
        },
      })
      expect(untouchedGone).toBe(0)
      expect(
        await AppDataSource.getRepository(AuditLog).count({
          where: { action: 'FINANCIAL_PERSON_ASSIGNMENT_BACKFILL' },
        }),
      ).toBe(auditAfter)

      await migration.up(qr)
    } finally {
      await qr.release()
    }

    await expectKeys(networkAdmin.id, network.id, [
      'financial.dashboard.portfolio',
      'vcp.calculator',
    ])
    const revokedActive = await AppDataSource.getRepository(UserFeatureAssignment).count({
      where: {
        userId: networkAdmin.id,
        orgId: network.id,
        featureKey: 'vcp.planner',
        revokedAt: IsNull(),
      },
    })
    expect(revokedActive).toBe(0)
    const second = await runBackfill()
    expect(second.rowsCreated).toBe(0)
  })
})

async function member(orgId: number, isAdmin: boolean, isProvider: boolean, prefix: string) {
  const org = await AppDataSource.getRepository(Org).findOneByOrFail({ id: orgId })
  const user = await saveTestUser(org, { isAdmin, isProvider, prefix })
  await saveTestMembership(user.id, orgId, { isAdmin, isProvider })
  return user
}

async function enable(orgId: number, roleKey: string, keys: readonly string[]) {
  for (const featureKey of keys) {
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId, roleKey, featureKey },
      { enabled: true },
    )
  }
}

async function expectKeys(userId: number, orgId: number, keys: readonly string[]) {
  const rows = await AppDataSource.getRepository(UserFeatureAssignment).find({
    where: { userId, orgId, revokedAt: IsNull() },
  })
  expect(rows.map((row) => row.featureKey).sort()).toEqual([...keys].sort())
}

async function runBackfill() {
  const qr = AppDataSource.createQueryRunner()
  try {
    return await backfillFinancialPersonAssignments(qr)
  } finally {
    await qr.release()
  }
}
