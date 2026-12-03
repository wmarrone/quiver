import request from 'supertest'
import { IsNull } from 'typeorm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Equipment } from '../../entities/Equipment'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { backfillFinancialPersonAssignments } from '../../migrations/1745645100149-FinancialPersonAssignmentBackfill'
import {
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'
import {
  AUD_PRACTICE_TYPE,
  makeTestApp,
  NETWORK_TYPE,
  seedNetworkFixture,
} from './networkFeatureAssignmentsTestHarness'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const SUPPORT_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code
const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code

const FINANCIAL_KEYS = ['financial.dashboard.portfolio', 'vcp.calculator', 'vcp.planner'] as const

async function runBackfill() {
  const qr = AppDataSource.createQueryRunner()
  try {
    return await backfillFinancialPersonAssignments(qr)
  } finally {
    await qr.release()
  }
}

describeOrSkip('QVR-281 per-person financial and VCP keys', () => {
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

  it('AC1 and AC2: a network user can keep IWMS after the four keys are revoked, and one VCP key can be revoked alone', async () => {
    const f = await seedNetworkFixture()
    let current: SessionState | undefined = { userId: f.admin1.id }
    const app = makeTestApp(() => current)

    for (const featureKey of FINANCIAL_KEYS) {
      const created = await request(app)
        .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
        .send({ featureKey, practices: 'all', reasonCode: 'role_responsibility' })
      expect(created.status).toBe(201)
    }
    const facilities = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(facilities.status).toBe(201)

    for (const featureKey of FINANCIAL_KEYS) {
      const row = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
        userId: f.admin2.id,
        orgId: f.net.id,
        featureKey,
        revokedAt: IsNull(),
      })
      const revoked = await request(app).post(`/api/feature-assignments/${row.slug}/revoke`)
      expect(revoked.status).toBe(200)
      const audit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'FEATURE_ASSIGNMENT_REVOKED', resourceId: f.admin2.id },
        order: { id: 'DESC' },
      })
      expect(audit?.details).toMatchObject({ featureKey })
      expect(JSON.stringify(audit?.details)).not.toMatch(/cents|revenue/i)
    }

    current = { userId: f.admin2.id }
    expect((await request(app).get('/api/locations')).status).toBe(200)
    expect((await request(app).get('/api/financial/portfolio/month-to-date')).status).toBe(403)
    expect((await request(app).get('/api/vcp/planner/actuals')).status).toBe(403)
    expect((await request(app).get('/api/vcp/kpi-history')).status).toBe(403)
    expect((await request(app).post('/api/archimedes/simulate').send({})).status).toBe(403)

    current = { userId: f.admin1.id }
    for (const featureKey of FINANCIAL_KEYS) {
      const peer = await request(app)
        .post(`/api/users/${f.staff.slug}/memberships/${f.net.slug}/feature-assignments`)
        .send({ featureKey, practices: 'all', reasonCode: 'role_responsibility' })
      expect(peer.status).toBe(201)
    }
    const plannerOnlyOff = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail(
      {
        userId: f.staff.id,
        orgId: f.net.id,
        featureKey: 'vcp.planner',
        revokedAt: IsNull(),
      },
    )
    expect(
      (await request(app).post(`/api/feature-assignments/${plannerOnlyOff.slug}/revoke`)).status,
    ).toBe(200)

    current = { userId: f.staff.id }
    expect((await request(app).get('/api/vcp/planner/actuals')).status).toBe(403)
    expect((await request(app).get('/api/financial/portfolio/month-to-date')).status).toBe(200)
    expect((await request(app).get('/api/vcp/kpi-history')).status).not.toBe(403)
  })

  it('AC3 and AC6: a practice manager loses the practice keys without losing facilities, and the portfolio key does not apply', async () => {
    const f = await seedNetworkFixture()
    const manager = await saveTestUser(f.practiceA, {
      isAdmin: true,
      isProvider: false,
      prefix: 'prac',
    })
    await saveTestMembership(manager.id, f.practiceA.id, { isAdmin: true, isProvider: false })
    const peer = await saveTestUser(f.practiceA, {
      isAdmin: true,
      isProvider: false,
      prefix: 'peer',
    })
    await saveTestMembership(peer.id, f.practiceA.id, { isAdmin: true, isProvider: false })

    let current: SessionState | undefined = { userId: f.operator.id }
    const app = makeTestApp(() => current)
    const practiceKeys = ['financial.dashboard.practice', 'vcp.calculator', 'vcp.planner'] as const
    for (const user of [manager, peer]) {
      for (const featureKey of practiceKeys) {
        const created = await request(app)
          .post(`/api/users/${user.slug}/memberships/${f.practiceA.slug}/feature-assignments`)
          .send({ featureKey, practices: 'all', reasonCode: 'role_responsibility' })
        expect(created.status).toBe(201)
      }
    }
    for (const featureKey of practiceKeys) {
      const row = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
        userId: manager.id,
        orgId: f.practiceA.id,
        featureKey,
        revokedAt: IsNull(),
      })
      expect((await request(app).post(`/api/feature-assignments/${row.slug}/revoke`)).status).toBe(
        200,
      )
    }

    current = { userId: manager.id }
    expect((await request(app).get('/api/financial/practice/month-to-date')).status).toBe(403)
    expect((await request(app).get('/api/vcp/planner/actuals')).status).toBe(403)
    expect((await request(app).post('/api/archimedes/simulate').send({})).status).toBe(403)
    expect((await request(app).get('/api/locations')).status).toBe(200)

    current = { userId: peer.id }
    expect((await request(app).get('/api/financial/practice/month-to-date')).status).toBe(200)

    current = { userId: f.admin1.id }
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: f.net.id, roleKey: 'org_admin', featureKey: 'financial.dashboard.practice' },
      { enabled: true },
    )
    const wrong = await request(app)
      .post(`/api/users/${f.admin2.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'financial.dashboard.practice',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(wrong.status).toBe(201)
    current = { userId: f.admin2.id }
    const access = await request(app).get('/api/me/feature-access')
    expect(access.body.decisions['financial.dashboard.practice']).toMatchObject({
      granted: false,
      reason: 'org-type-not-applicable',
    })
  })

  it('AC4 and AC7: a practice-group manager can lose portfolio and VCP, and a lowered ceiling still denies', async () => {
    const f = await seedNetworkFixture()
    const pg = await createOrgWithMaterializedGrants(`QVR281 PG ${f.tag}`, NETWORK_TYPE, true)
    const manager = await saveTestUser(pg, { isAdmin: true, isProvider: false, prefix: 'pgm' })
    await saveTestMembership(manager.id, pg.id, { isAdmin: true, isProvider: false })
    const peer = await saveTestUser(pg, { isAdmin: true, isProvider: false, prefix: 'pgp' })
    await saveTestMembership(peer.id, pg.id, { isAdmin: true, isProvider: false })

    let current: SessionState | undefined = { userId: f.operator.id }
    const app = makeTestApp(() => current)
    for (const user of [manager, peer]) {
      for (const featureKey of FINANCIAL_KEYS) {
        const created = await request(app)
          .post(`/api/users/${user.slug}/memberships/${pg.slug}/feature-assignments`)
          .send({ featureKey, practices: 'all', reasonCode: 'role_responsibility' })
        expect(created.status).toBe(201)
      }
    }
    const practiceKey = await request(app)
      .post(`/api/users/${manager.slug}/memberships/${pg.slug}/feature-assignments`)
      .send({
        featureKey: 'financial.dashboard.practice',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(practiceKey.status).toBe(400)

    for (const featureKey of FINANCIAL_KEYS) {
      const row = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
        userId: manager.id,
        orgId: pg.id,
        featureKey,
        revokedAt: IsNull(),
      })
      expect((await request(app).post(`/api/feature-assignments/${row.slug}/revoke`)).status).toBe(
        200,
      )
    }
    current = { userId: manager.id }
    expect((await request(app).get('/api/financial/portfolio/month-to-date')).status).toBe(403)
    expect((await request(app).get('/api/vcp/planner/actuals')).status).toBe(403)
    current = { userId: peer.id }
    expect((await request(app).get('/api/financial/portfolio/month-to-date')).status).toBe(200)

    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: pg.id, roleKey: 'practice_manager', featureKey: 'financial.dashboard.portfolio' },
      { enabled: false },
    )
    current = { userId: peer.id }
    const denied = await request(app).get('/api/financial/portfolio/month-to-date')
    expect(denied.status).toBe(403)
    expect(denied.body.reason).toBe('not-granted')
  })

  it('AC5: backfill restores Support Service, Investor, Platform, and practice access, and a second run adds nothing', async () => {
    const tag = `qvr281-bf`
    const support = await createOrgWithMaterializedGrants(`Support ${tag}`, SUPPORT_TYPE, false)
    const investor = await createOrgWithMaterializedGrants(`Investor ${tag}`, INVESTOR_TYPE, false)
    const platform = await createOrgWithMaterializedGrants(`Platform ${tag}`, PLATFORM_TYPE, false)
    const practice = await createOrgWithMaterializedGrants(
      `Practice ${tag}`,
      AUD_PRACTICE_TYPE,
      false,
    )

    const supportUser = await saveTestUser(support, {
      isAdmin: true,
      isProvider: false,
      prefix: 'su',
    })
    await saveTestMembership(supportUser.id, support.id, { isAdmin: true, isProvider: false })
    const investorUser = await saveTestUser(investor, {
      isAdmin: false,
      isProvider: false,
      prefix: 'inv',
    })
    await saveTestMembership(investorUser.id, investor.id, { isAdmin: false, isProvider: false })
    const platformUser = await saveTestUser(platform, {
      isAdmin: true,
      isProvider: false,
      prefix: 'plat',
    })
    await saveTestMembership(platformUser.id, platform.id, { isAdmin: true, isProvider: false })
    const practiceUser = await saveTestUser(practice, {
      isAdmin: false,
      isProvider: true,
      prefix: 'prov',
    })
    await saveTestMembership(practiceUser.id, practice.id, { isAdmin: false, isProvider: true })

    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: platform.id, roleKey: 'platform_admin', featureKey: 'vcp.calculator' },
      { enabled: true },
    )
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: support.id, featureKey: 'vcp.calculator' },
      { enabled: false },
    )
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: support.id, featureKey: 'vcp.planner' },
      { enabled: false },
    )

    let current: SessionState | undefined = { userId: supportUser.id }
    const app = makeTestApp(() => current)
    expect((await request(app).get('/api/financial/portfolio/month-to-date')).status).toBe(403)
    current = { userId: investorUser.id }
    expect((await request(app).get('/api/vcp/planner/actuals')).status).toBe(403)
    current = { userId: platformUser.id }
    expect((await request(app).post('/api/archimedes/simulate').send({})).status).toBe(403)
    current = { userId: practiceUser.id }
    expect((await request(app).get('/api/financial/practice/month-to-date')).status).toBe(403)

    const first = await runBackfill()
    expect(first.rowsCreated).toBeGreaterThan(0)
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'FINANCIAL_PERSON_ASSIGNMENT_BACKFILL' },
      order: { id: 'DESC' },
    })
    expect(audit?.details).toMatchObject({ distinctMemberships: expect.any(Number) })
    expect(JSON.stringify(audit?.details)).not.toMatch(/userId|userSlug|@/)

    current = { userId: supportUser.id }
    expect((await request(app).get('/api/financial/portfolio/month-to-date')).status).toBe(200)
    expect((await request(app).get('/api/vcp/planner/actuals')).status).toBe(403)
    current = { userId: investorUser.id }
    expect((await request(app).get('/api/vcp/planner/actuals')).status).not.toBe(403)
    current = { userId: platformUser.id }
    expect((await request(app).post('/api/archimedes/simulate').send({})).status).not.toBe(403)
    current = { userId: practiceUser.id }
    expect((await request(app).get('/api/financial/practice/month-to-date')).status).toBe(200)

    const second = await runBackfill()
    expect(second.rowsCreated).toBe(0)
  })

  it('AC8: self-assignment of a financial key is forbidden and audited without amounts', async () => {
    const f = await seedNetworkFixture()
    const current: SessionState | undefined = { userId: f.admin1.id }
    const app = makeTestApp(() => current)
    const self = await request(app)
      .post(`/api/users/${f.admin1.slug}/memberships/${f.net.slug}/feature-assignments`)
      .send({
        featureKey: 'financial.dashboard.portfolio',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(self.status).toBe(403)
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'AUTHZ_FORBIDDEN', resourceId: f.admin1.id },
      order: { id: 'DESC' },
    })
    expect(audit?.details).toMatchObject({ reason: 'self_assignment_forbidden' })
    expect(JSON.stringify(audit?.details)).not.toMatch(/cents|revenue/i)
  })

  it('AC9: equipment cost and clinical invoices stay available without a financial key', async () => {
    const f = await seedNetworkFixture()
    const manager = await saveTestUser(f.practiceA, {
      isAdmin: true,
      isProvider: false,
      prefix: 'amt',
    })
    await saveTestMembership(manager.id, f.practiceA.id, { isAdmin: true, isProvider: false })
    await AppDataSource.getRepository(Equipment).save(
      AppDataSource.getRepository(Equipment).create({
        orgId: f.practiceA.id,
        category: 1,
        equipmentType: 1,
        purchaseCostCents: '125000',
        currentValueCents: '80000',
        deactivatedAt: null,
      }),
    )

    const current: SessionState | undefined = { userId: manager.id }
    const app = makeTestApp(() => current)
    const equipment = await request(app).get('/api/equipment')
    expect(equipment.status).toBe(200)
    expect(equipment.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ purchaseCostCents: '125000', currentValueCents: '80000' }),
      ]),
    )
    const invoices = await request(app).get('/api/cdr/invoices')
    expect(invoices.status).toBe(200)
    const access = await request(app).get('/api/me/feature-access')
    expect(access.body.decisions['financial.dashboard.practice'].granted).toBe(false)
  })

  it('rejects a practice list on a support service and keeps IWMS role-based there', async () => {
    const support = await createOrgWithMaterializedGrants(
      'QVR281 support scope',
      SUPPORT_TYPE,
      false,
    )
    const admin = await saveTestUser(support, { isAdmin: true, isProvider: false, prefix: 'ssa' })
    await saveTestMembership(admin.id, support.id, { isAdmin: true, isProvider: false })
    const member = await saveTestUser(support, { isAdmin: false, isProvider: false, prefix: 'ssu' })
    await saveTestMembership(member.id, support.id, { isAdmin: false, isProvider: false })

    const current: SessionState | undefined = { userId: admin.id }
    const app = makeTestApp(() => current)
    const selected = await request(app)
      .post(`/api/users/${member.slug}/memberships/${support.slug}/feature-assignments`)
      .send({
        featureKey: 'financial.dashboard.portfolio',
        practices: ['not-a-practice'],
        reasonCode: 'role_responsibility',
      })
    expect(selected.status).toBe(400)
    const facilities = await request(app)
      .post(`/api/users/${member.slug}/memberships/${support.slug}/feature-assignments`)
      .send({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      })
    expect(facilities.status).toBe(400)
  })
})
