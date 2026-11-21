import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { FINANCIAL_DASHBOARD_AUDIT_ACTIONS } from '../../../apps/api/src/audit/financialDashboardAuditActions'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { describeDb } from '../setup'
import {
  cleanupForecastWorld,
  forecastClock,
  seedForecastWorld,
  type ForecastUser,
  type ForecastWorld,
} from './forecastWorld'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode }
})

const clock = forecastClock()

const ROW_KEYS = [
  'amountCents',
  'appointmentTypeName',
  'ehrId',
  'locationName',
  'locationSlug',
  'patientDisplayName',
  'patientSlug',
  'scheduledAt',
  'slug',
  'sunoUrl',
  'unattributed',
  'visitStatus',
]

describeDb.skipIf(!clock.roomy)('integration: financial opportunity visit list', () => {
  let world: ForecastWorld
  let app: Express
  let idTokenSigningKey: KeyLike

  beforeAll(async () => {
    world = await seedForecastWorld('oppv', clock.now)
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
  })

  afterAll(async () => {
    if (world != null) await cleanupForecastWorld(world.practiceOrgIds)
  })

  async function login(who: ForecastUser): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email: who.email,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })
    return agent
  }

  async function auditCount(userId: number): Promise<number> {
    const rows = await AppDataSource.query(
      'SELECT COUNT(*) AS n FROM audit_log WHERE action = ? AND actor_user_id = ?',
      [FINANCIAL_DASHBOARD_AUDIT_ACTIONS.opportunityVisitsRead, userId],
    )
    return Number(rows[0]?.n ?? 0)
  }

  function practiceASlugs(): string[] {
    return [...world.counted.main, ...world.counted.annex, ...world.counted.unattributed].sort()
  }

  it('lists exactly the counted visits to a PHI user and audits the read (AC5)', async () => {
    const admin = await login(world.admin)
    const res = await admin
      .get('/api/financial/practice/opportunity-visits')
      .query({ limit: '100' })
      .expect(200)
    expect(res.body.total).toBe(practiceASlugs().length)
    const items = res.body.items as Array<Record<string, unknown>>
    expect(items.map((row) => row.slug).sort()).toEqual(practiceASlugs())
    for (const row of items) {
      expect(Object.keys(row).sort()).toEqual(ROW_KEYS)
    }
    const flagged = items.find((row) => row.slug === world.counted.main[0])
    expect(flagged?.amountCents).toBe('15000')
    expect(await auditCount(world.admin.user.id)).toBe(1)

    const investor = await login(world.investorAdmin)
    const before = await auditCount(world.investorAdmin.user.id)
    await investor
      .get('/api/financial/portfolio/opportunity-visits')
      .query({ limit: '100' })
      .expect(403)
    expect(await auditCount(world.investorAdmin.user.id)).toBe(before)
  })

  it('limits a unit-scoped user to visits at granted locations (AC5)', async () => {
    const unitUser = await login(world.unitUser)
    const res = await unitUser
      .get('/api/financial/practice/opportunity-visits')
      .query({ limit: '100' })
      .expect(200)
    const slugs = (res.body.items as Array<{ slug: string }>).map((r) => r.slug)
    expect(slugs.sort()).toEqual([...world.counted.main].sort())
  })

  it('refuses a caller without PHI access, and does not audit a read (AC5)', async () => {
    const partner = await login(world.partnerAdmin)
    const partnerDenied = await partner
      .get('/api/financial/portfolio/opportunity-visits')
      .set('X-Org-Context', world.practiceA.slug)
    expect(partnerDenied.status, JSON.stringify(partnerDenied.body)).toBe(403)
    expect(partnerDenied.body.type).toContain('phi-restricted-context')
    expect(await auditCount(world.partnerAdmin.user.id)).toBe(0)

    const investor = await login(world.investorAdmin)
    const investorDenied = await investor
      .get('/api/financial/portfolio/opportunity-visits')
      .set('X-Org-Context', world.practiceA.slug)
    expect(investorDenied.status, JSON.stringify(investorDenied.body)).toBe(403)
    expect(investorDenied.body.type).toContain('phi-restricted-context')
  })

  it('refuses a membership with nonclinical scope none (AC5)', async () => {
    const none = await login(world.noneUser)
    await none.get('/api/financial/practice/opportunity-visits').expect(403)
    expect(await auditCount(world.noneUser.user.id)).toBe(0)
  })
})
