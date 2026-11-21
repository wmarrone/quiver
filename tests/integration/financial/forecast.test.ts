import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { NONCLINICAL_SCOPE_BY_KEY, orgUsesNonclinicalGrants } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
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

const RESPONSE_KEYS = ['asOf', 'billingQueue', 'opportunityVisits', 'upcomingInvoiced', 'view']
const VISIT_BUCKET_KEYS = [
  'invoicedCents',
  'locationName',
  'locationSlug',
  'unattributed',
  'visitCount',
]
const QUEUE_ROW_KEYS = [
  'invoiceCount',
  'invoicedCents',
  'locationName',
  'locationSlug',
  'unattributed',
]

describeDb.skipIf(!clock.roomy)('integration: financial forecast opportunity visits', () => {
  let world: ForecastWorld
  let app: Express
  let idTokenSigningKey: KeyLike

  beforeAll(async () => {
    world = await seedForecastWorld('fcst', clock.now)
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

  function practiceABuckets(): unknown[] {
    return [
      {
        locationSlug: world.annex.slug,
        locationName: 'Alpha Annex',
        unattributed: false,
        visitCount: 1,
        invoicedCents: '2000',
      },
      {
        locationSlug: world.main.slug,
        locationName: 'Alpha Main',
        unattributed: false,
        visitCount: 6,
        invoicedCents: '15000',
      },
      {
        locationSlug: null,
        locationName: 'Unattributed',
        unattributed: true,
        visitCount: 1,
        invoicedCents: '300',
      },
    ]
  }

  it('counts only opportunity visits from now through the location month (AC1)', async () => {
    const admin = await login(world.admin)
    const practice = await admin.get('/api/financial/practice/forecast').expect(200)
    expect(practice.body.opportunityVisits).toEqual(practiceABuckets())

    const investor = await login(world.investorAdmin)
    const portfolio = await investor.get('/api/financial/portfolio/forecast').expect(200)
    expect(portfolio.body.opportunityVisits).toEqual(practiceABuckets())
  })

  it('limits a unit-scoped user to granted locations, without unattributed rows (AC1)', async () => {
    const unitUser = await login(world.unitUser)
    const res = await unitUser.get('/api/financial/practice/forecast').expect(200)
    expect(res.body.opportunityVisits).toEqual([
      {
        locationSlug: world.main.slug,
        locationName: 'Alpha Main',
        unattributed: false,
        visitCount: 6,
        invoicedCents: '15000',
      },
    ])
    await unitUser
      .get('/api/financial/practice/forecast')
      .query({ locationId: String(world.annex.id) })
      .expect(404)
  })

  it('returns 403 to a membership with nonclinical scope none (AC2)', async () => {
    const membership = await AppDataSource.getRepository(UserOrgMembership).findOneOrFail({
      where: { userId: world.noneUser.user.id, orgId: world.practiceA.id },
    })
    expect(membership.isAdmin).toBe(false)
    expect(membership.nonclinicalScope).toBe(NONCLINICAL_SCOPE_BY_KEY.get('none')!.code)
    expect(
      orgUsesNonclinicalGrants(world.practiceA.type, world.practiceA.isPracticeGroup === true),
    ).toBe(true)
    const activeUnits = await AppDataSource.query(
      'SELECT COUNT(*) AS n FROM operating_unit WHERE org_id = ? AND deactivated_at IS NULL',
      [world.practiceA.id],
    )
    expect(Number(activeUnits[0]?.n)).toBeGreaterThan(0)

    const none = await login(world.noneUser)
    await none.get('/api/financial/practice/forecast').expect(403)
  })

  it('never counts another organization, even when the request names it (AC3)', async () => {
    const admin = await login(world.admin)
    await admin
      .get('/api/financial/practice/forecast')
      .query({ practiceSlug: world.practiceB.slug })
      .expect(404)
    await admin
      .get('/api/financial/practice/forecast')
      .set('X-Org-Context', world.practiceB.slug)
      .expect(403)

    const investor = await login(world.investorAdmin)
    await investor
      .get('/api/financial/portfolio/forecast')
      .query({ practiceSlug: world.practiceB.slug })
      .expect(404)
    const focused = await investor
      .get('/api/financial/portfolio/forecast')
      .query({ practiceSlug: world.practiceA.slug })
      .expect(200)
    expect(focused.body.opportunityVisits).toEqual(practiceABuckets())
  })

  it('serves a caller without PHI access only aggregate keys (AC4)', async () => {
    const partner = await login(world.partnerAdmin)
    await expectNoPhi(partner, world.practiceA.slug)
    const practice = await partner
      .get('/api/financial/portfolio/forecast')
      .set('X-Org-Context', world.practiceA.slug)
      .expect(200)
    expectAggregateShape(practice.body)
    expect(practice.body.opportunityVisits).toEqual(practiceABuckets())

    const investor = await login(world.investorAdmin)
    await expectNoPhi(investor, world.practiceA.slug)
    const portfolio = await investor
      .get('/api/financial/portfolio/forecast')
      .set('X-Org-Context', world.practiceA.slug)
      .expect(200)
    expectAggregateShape(portfolio.body)
    expect(portfolio.body.opportunityVisits).toEqual(practiceABuckets())
  })
})

async function expectNoPhi(
  agent: ReturnType<typeof request.agent>,
  orgContextSlug: string,
): Promise<void> {
  const me = await agent.get('/api/me').set('X-Org-Context', orgContextSlug).expect(200)
  expect(me.body.principal.canAccessPhi).toBe(false)
}

function expectAggregateShape(body: Record<string, unknown>): void {
  expect(Object.keys(body).sort()).toEqual(RESPONSE_KEYS)
  for (const bucket of body.opportunityVisits as Array<Record<string, unknown>>) {
    expect(Object.keys(bucket).sort()).toEqual(VISIT_BUCKET_KEYS)
  }
  for (const listKey of ['billingQueue', 'upcomingInvoiced'] as const) {
    for (const row of body[listKey] as Array<Record<string, unknown>>) {
      expect(Object.keys(row).sort()).toEqual(QUEUE_ROW_KEYS)
    }
  }
}
