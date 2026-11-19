import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { DEFINITION_VERSION, KPI_HISTORY_GROUPS } from '@quiver/definitions'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { RptOrgLocationMonthlyKpiSnapshot } from '../../../apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot'
import { evaluateMonthlyKpis } from '../../../apps/api/src/services/kpiHistory/evaluateMonthlyKpis'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../../../apps/api/src/services/kpiHistory/kpiHistoryVersions'
import { emptyMonthlyKpiPrimitives } from '../../../apps/api/src/services/kpiHistory/poolMonthlyKpiPrimitives'
import { ORG_NETWORK_MAX_DEPTH } from '../../../apps/api/src/services/orgs/orgNetworkDepth'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  cleanupWorld,
  PORTFOLIO,
  PRACTICE,
  seedWorld,
  ZONE,
  type Caller,
  type World,
} from '../helpers/rollupWorld'
import { seedOrg } from '../seed/seedOrg'
import { seedRelationship } from '../seed/seedRelationship'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { describeDb } from '../setup'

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

const CLOSED_MONTH = '2026-10'
const NEAR_HOURS = 7
const DEEP_HOURS = 12

type HistoryBody = {
  months: string[]
  scope: {
    slug: string | null
    notes?: Record<string, string>
    includedPracticeCount?: number
    values: Record<string, Array<{ value: number | null }>>
  }
  breakdown?: Array<{
    slug: string | null
    values: Record<string, Array<{ value: number | null }>>
  }>
}

type ScopeBody = {
  nodes: Array<{ kind: string; slug: string | null; name: string }>
  defaultSelection: string[]
}

describeDb('integration: KPI history on the shared rollup graph', () => {
  let world: World
  let app: Express
  let idTokenSigningKey: KeyLike
  let holdingAgent: ReturnType<typeof request.agent>
  let r1Agent: ReturnType<typeof request.agent>
  let supportAgent: ReturnType<typeof request.agent>
  let networkAgent: ReturnType<typeof request.agent>
  let investorAgent: ReturnType<typeof request.agent>
  let stakeholderAgent: ReturnType<typeof request.agent>

  beforeAll(async () => {
    world = await seedWorld()
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
    holdingAgent = await login(world.holdingUser)
    r1Agent = await login(world.r1User)
    supportAgent = await login(world.sUser)
    networkAgent = await login(world.networkUser)
    investorAgent = await login(world.investorUser)
    stakeholderAgent = await login(world.stakeholderUser)
  })

  afterAll(async () => {
    if (world == null || !AppDataSource.isInitialized) return
    await AppDataSource.query(
      `DELETE FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
      [world.orgIds],
    )
    await cleanupWorld(world.orgIds)
  })

  async function login(who: Caller): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email: who.email,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })
    return agent
  }

  it('pools unequal ratios, a closed location, and unattributed into one group', async () => {
    const second = await seedOrg(AppDataSource, {
      name: `Holding sibling ${generateSlug()}`,
      type: PRACTICE,
    })
    world.orgIds.push(second.id)
    await seedRelationship(AppDataSource, {
      sourceOrgId: world.holdingHome.id,
      targetOrgId: second.id,
      context: PORTFOLIO,
    })
    const siblingLocation = new Location()
    siblingLocation.orgId = second.id
    siblingLocation.name = 'Sibling clinic'
    siblingLocation.type = 'clinic'
    siblingLocation.timeZone = ZONE
    siblingLocation.internalCode = generateSlug()
    siblingLocation.operatingUnitId = null
    siblingLocation.deactivatedAt = null
    await AppDataSource.getRepository(Location).save(siblingLocation)

    const closed = new Location()
    closed.orgId = world.holdingNear.org.id
    closed.name = 'Closed clinic'
    closed.type = 'clinic'
    closed.timeZone = ZONE
    closed.internalCode = generateSlug()
    closed.operatingUnitId = world.holdingNear.unit.id
    closed.deactivatedAt = new Date('2026-09-01T00:00:00.000Z')
    const savedClosed = await AppDataSource.getRepository(Location).save(closed)

    const openPart = {
      closeClosedCount: 1,
      closeNewPatientCount: 2,
      existingPatients: 1,
      activeDatabase: 2,
    }
    const closedPart = {
      closeClosedCount: 30,
      closeNewPatientCount: 100,
      existingPatients: 30,
      activeDatabase: 100,
    }
    const unattributedPart = { closeClosedCount: 5, closeNewPatientCount: 10 }
    await storePrimitives(world.holdingNear.org.id, world.holdingNear.location.id, openPart)
    await storePrimitives(world.holdingNear.org.id, savedClosed.id, closedPart)
    await storePrimitives(world.holdingNear.org.id, 0, unattributedPart)
    const nearTotal = {
      closeClosedCount: 36,
      closeNewPatientCount: 112,
      existingPatients: 31,
      activeDatabase: 102,
      activeDatabasePracticeDistinct: 1,
    }
    const siblingTotal = {
      existingPatients: 10,
      activeDatabase: 10,
      activeDatabasePracticeDistinct: 1,
    }
    await storePrimitives(world.holdingNear.org.id, -1, nearTotal)
    await storePrimitives(second.id, -1, siblingTotal)

    const unit = await readHistory(holdingAgent, world.holdingHome.slug, {
      scopeKind: 'operatingUnit',
      scopeSlug: world.holdingNear.unit.slug,
    })
    expect(unit.status, JSON.stringify(unit.body)).toBe(200)
    const unitBody = unit.body as HistoryBody
    expect(valueOf(unitBody.scope, 'vcp.close-rate')).toBe(percent2(31, 102))
    expect(valueOf(unitBody.scope, 'vcp.close-rate')).not.toBe(percent2(1, 2))
    expect(unitBody.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_locations' })

    const practice = await readHistory(holdingAgent, world.holdingHome.slug, {
      scopeKind: 'practice',
      scopeSlug: world.holdingNear.org.slug,
    })
    expect(practice.status, JSON.stringify(practice.body)).toBe(200)
    const practiceBody = practice.body as HistoryBody
    expect(valueOf(practiceBody.scope, 'vcp.close-rate')).toBe(percent2(36, 112))
    expect(practiceBody.scope.notes).toBeUndefined()
    expect(practiceBody.scope.includedPracticeCount).toBeUndefined()

    const group = await readHistory(holdingAgent, world.holdingHome.slug, {
      scopeKind: 'practiceGroup',
      scopeSlug: world.holdingHome.slug,
    })
    expect(group.status, JSON.stringify(group.body)).toBe(200)
    const groupBody = group.body as HistoryBody
    expect(valueOf(groupBody.scope, 'vcp.active-database')).toBe(2)
    expect(groupBody.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_practices' })
    expect(groupBody.scope.includedPracticeCount).toBeGreaterThanOrEqual(2)
    expect(childValue(groupBody, world.holdingNear.org.slug, 'vcp.close-rate')).toBe(
      valueOf(practiceBody.scope, 'vcp.close-rate'),
    )
    const pooled = evaluateMonthlyKpis(
      [
        { ...emptyMonthlyKpiPrimitives(), ...nearTotal },
        { ...emptyMonthlyKpiPrimitives(), ...siblingTotal },
      ],
      { year: 2026, month: 10, openMonth: false },
    )['vcp.existing-seen-rate'].value
    const nearRate = evaluateMonthlyKpis([{ ...emptyMonthlyKpiPrimitives(), ...nearTotal }], {
      year: 2026,
      month: 10,
      openMonth: false,
    })['vcp.existing-seen-rate'].value
    const siblingRate = evaluateMonthlyKpis([{ ...emptyMonthlyKpiPrimitives(), ...siblingTotal }], {
      year: 2026,
      month: 10,
      openMonth: false,
    })['vcp.existing-seen-rate'].value
    expect(valueOf(groupBody.scope, 'vcp.existing-seen-rate')).toBe(pooled)
    expect(nearRate).not.toBeNull()
    expect(siblingRate).not.toBeNull()
    expect(valueOf(groupBody.scope, 'vcp.existing-seen-rate')).not.toBe(
      ((nearRate ?? 0) + (siblingRate ?? 0)) / 2,
    )

    const location = await readHistory(holdingAgent, world.holdingHome.slug, {
      scopeKind: 'location',
      scopeSlug: world.holdingNear.location.slug,
    })
    expect(location.status).toBe(200)
    expect((location.body as HistoryBody).scope.notes).toBeUndefined()
    const blank = await readHistory(holdingAgent, world.holdingNear.org.slug, {
      scopeKind: 'unattributed',
    })
    expect(blank.status, JSON.stringify(blank.body)).toBe(200)
    const blankBody = blank.body as HistoryBody
    expect(blankBody.scope.notes).toBeUndefined()
    expect(valueOf(blankBody.scope, 'vcp.close-rate')).toBe(percent2(5, 10))

    const owned = new OperatingUnit()
    owned.orgId = world.holdingDeepGroup.id
    owned.name = 'Group owned unit'
    owned.code = null
    owned.deactivatedAt = null
    const savedOwned = await AppDataSource.getRepository(OperatingUnit).save(owned)
    const groupUnit = await readHistory(holdingAgent, world.holdingHome.slug, {
      scopeKind: 'operatingUnit',
      scopeSlug: savedOwned.slug,
    })
    const missing = await readHistory(holdingAgent, world.holdingHome.slug, {
      scopeKind: 'practice',
      scopeSlug: 'missing-practice',
    })
    expect(groupUnit.status).toBe(404)
    expect(missing.status).toBe(404)
    expect(groupUnit.body).toEqual(missing.body)
  })

  it('keeps each caller inside the sourced organization and its deep group', async () => {
    const cases = [
      {
        agent: networkAgent,
        home: world.networkHome,
        near: world.networkNear,
        deep: world.networkDeep,
        group: world.networkDeepGroup,
        absent: world.networkExcluded.sibling.org.slug,
      },
      {
        agent: holdingAgent,
        home: world.holdingHome,
        near: world.holdingNear,
        deep: world.holdingDeep,
        group: world.holdingDeepGroup,
        absent: world.holdingExcluded.sibling.org.slug,
      },
      {
        agent: investorAgent,
        home: world.investor,
        near: world.held,
        deep: world.deepPractice,
        group: world.deepGroup,
        absent: world.otherInvestorPractice.org.slug,
      },
      {
        agent: stakeholderAgent,
        home: world.stakeholderHome,
        near: world.stakeholderNear,
        deep: world.stakeholderDeep,
        group: world.stakeholderDeepGroup,
        absent: world.notSourced.org.slug,
      },
    ]
    const savedHours: SavedPracticeSnapshot[] = []
    try {
      for (const item of cases) {
        savedHours.push(await capturePracticeSnapshot(item.near.org.id))
        savedHours.push(await capturePracticeSnapshot(item.deep.org.id))
        await storeHours(item.near.org.id, 3)
        await storeHours(item.deep.org.id, 4)
        const organization = await readHistory(item.agent, item.home.slug, {
          scopeKind: 'organization',
          scopeSlug: item.home.slug,
        })
        expect(organization.status, JSON.stringify(organization.body)).toBe(200)
        const orgBody = organization.body as HistoryBody
        expect(childHours(orgBody, item.deep.org.slug)).toBe(4)
        expect(childHours(orgBody, item.near.org.slug)).toBe(3)
        expect(hoursOf(orgBody.scope)).toBeGreaterThanOrEqual(7)
        expect(childSlugs(orgBody)).not.toContain(item.absent)
        for (const groupId of KPI_HISTORY_GROUPS.map((row) => row.id)) {
          expect(orgBody.scope.values[groupId]).toBeDefined()
        }
        const scopes = await readScopes(item.agent, item.home.slug)
        const slugs = (scopes.body as ScopeBody).nodes.map((row) => row.slug)
        expect(slugs).toContain(item.deep.org.slug)
        expect(slugs).toContain(item.group.slug)
        expect(slugs).not.toContain(item.absent)
        const deepGroup = await readHistory(item.agent, item.home.slug, {
          scopeKind: 'practiceGroup',
          scopeSlug: item.group.slug,
        })
        expect(deepGroup.status, JSON.stringify(deepGroup.body)).toBe(200)
        const deepBody = deepGroup.body as HistoryBody
        expect(deepBody.scope.slug).toBe(item.group.slug)
        expect(childHours(deepBody, item.deep.org.slug)).toBe(4)
        expect(childSlugs(deepBody)).not.toContain(item.near.org.slug)
        const homeGroup = await readHistory(item.agent, item.home.slug, {
          scopeKind: 'practiceGroup',
          scopeSlug: item.home.slug,
        })
        if (homeGroup.status === 200) {
          const homeBody = homeGroup.body as HistoryBody
          expect(childHours(homeBody, item.near.org.slug)).toBe(3)
          expect(childHours(homeBody, item.deep.org.slug)).toBe(4)
        }
      }

      const heldParents = await AppDataSource.query<Array<{ slug: string }>>(
        `SELECT o.slug AS slug
         FROM org_relationship r
         JOIN org o ON o.id = r.source_org_id
        WHERE r.target_org_id = ? AND r.context = ? AND r.deactivated_at IS NULL`,
        [world.held.org.id, PORTFOLIO],
      )
      const investorScopes = await readScopes(investorAgent, world.investor.slug)
      const investorSlugs = (investorScopes.body as ScopeBody).nodes.map((row) => row.slug)
      expect(investorSlugs).toContain(world.held.org.slug)
      expect(investorSlugs).toContain(world.deepPractice.org.slug)
      expect(heldParents.length).toBeGreaterThan(0)
      const investorOrg = await readHistory(investorAgent, world.investor.slug, {
        scopeKind: 'organization',
        scopeSlug: world.investor.slug,
      })
      expect(childSlugs(investorOrg.body as HistoryBody)).toContain(world.held.org.slug)
      expect(childSlugs(investorOrg.body as HistoryBody)).not.toContain(
        world.otherInvestorPractice.org.slug,
      )
      expect(investorSlugs).not.toContain(world.behindSupport.org.slug)

      const region = await readHistory(r1Agent, world.r1.slug, {
        scopeKind: 'organization',
        scopeSlug: world.r1.slug,
      })
      expect(region.status, JSON.stringify(region.body)).toBe(200)
      expect(childSlugs(region.body as HistoryBody)).toContain(world.r1p.org.slug)
      expect(childSlugs(region.body as HistoryBody)).not.toContain(world.r2p.org.slug)

      const onlyDeep = await readHistory(holdingAgent, world.holdingDeepGroup.slug, {
        scopeKind: 'organization',
        scopeSlug: world.holdingDeepGroup.slug,
      })
      expect(onlyDeep.status, JSON.stringify(onlyDeep.body)).toBe(200)
      expect(childSlugs(onlyDeep.body as HistoryBody)).toContain(world.holdingDeep.org.slug)
      expect(childSlugs(onlyDeep.body as HistoryBody)).not.toContain(world.holdingNear.org.slug)

      const switched = await readScopes(stakeholderAgent, world.stakeholderNetwork.slug)
      expect((switched.body as ScopeBody).nodes.map((row) => row.slug)).not.toContain(
        world.notSourced.org.slug,
      )
      const empty = await readScopes(stakeholderAgent, world.notSourced.org.slug)
      expect((empty.body as ScopeBody).nodes).toEqual([])
      const stakeholderHistory = await readHistory(stakeholderAgent, world.stakeholderHome.slug, {
        scopeKind: 'organization',
        scopeSlug: world.stakeholderHome.slug,
      })
      expect(stakeholderHistory.status).toBe(200)
    } finally {
      for (const saved of savedHours.reverse()) {
        await restorePracticeSnapshot(saved)
      }
    }
  })

  it('keeps a closed practice under a group past the old depth cap', async () => {
    expect(
      await hops(world.holdingHome.id, world.holdingDeep.org.id, world.orgIds),
    ).toBeGreaterThan(ORG_NETWORK_MAX_DEPTH)

    const closedAt = new Date('2026-09-01T00:00:00.000Z')
    const locationRepo = AppDataSource.getRepository(Location)
    const closedLocations: Array<{ id: number; deactivatedAt: Date | null }> = []
    for (const orgId of [world.holdingNear.org.id, world.holdingDeep.org.id]) {
      const rows = await locationRepo.find({ where: { orgId } })
      for (const row of rows) {
        closedLocations.push({ id: row.id, deactivatedAt: row.deactivatedAt })
        row.deactivatedAt = closedAt
        await locationRepo.save(row)
      }
    }
    const savedNear = await capturePracticeSnapshot(world.holdingNear.org.id)
    const savedDeep = await capturePracticeSnapshot(world.holdingDeep.org.id)
    try {
      await storeHours(world.holdingNear.org.id, NEAR_HOURS)
      await storeHours(world.holdingDeep.org.id, DEEP_HOURS)
      const stored = await snapshotCount([world.holdingNear.org.id, world.holdingDeep.org.id])

      const deepGroup = await readHistory(holdingAgent, world.holdingHome.slug, {
        scopeKind: 'practiceGroup',
        scopeSlug: world.holdingDeepGroup.slug,
      })
      expect(deepGroup.status, JSON.stringify(deepGroup.body)).toBe(200)
      const deepBody = deepGroup.body as HistoryBody
      expect(deepBody.months).toEqual([CLOSED_MONTH])
      expect(deepBody.scope.slug).toBe(world.holdingDeepGroup.slug)
      expect(hoursOf(deepBody.scope)).toBe(DEEP_HOURS)
      expect(childHours(deepBody, world.holdingDeep.org.slug)).toBe(DEEP_HOURS)
      expect(childSlugs(deepBody)).not.toContain(world.holdingBehind.org.slug)
      expect(childSlugs(deepBody)).not.toContain(world.holdingHome.slug)

      const homeGroup = await readHistory(holdingAgent, world.holdingHome.slug, {
        scopeKind: 'practiceGroup',
        scopeSlug: world.holdingHome.slug,
      })
      expect(homeGroup.status, JSON.stringify(homeGroup.body)).toBe(200)
      const homeBody = homeGroup.body as HistoryBody
      expect(hoursOf(homeBody.scope)).toBe(NEAR_HOURS + DEEP_HOURS)
      expect(childHours(homeBody, world.holdingNear.org.slug)).toBe(NEAR_HOURS)
      expect(childHours(homeBody, world.holdingDeep.org.slug)).toBe(DEEP_HOURS)

      const organization = await readHistory(holdingAgent, world.holdingHome.slug, {
        scopeKind: 'organization',
        scopeSlug: world.holdingHome.slug,
      })
      expect(organization.status, JSON.stringify(organization.body)).toBe(200)
      const orgBody = organization.body as HistoryBody
      expect(hoursOf(orgBody.scope)).toBe(NEAR_HOURS + DEEP_HOURS)
      expect(childHours(orgBody, world.holdingDeep.org.slug)).toBe(DEEP_HOURS)
      expect(childHours(orgBody, world.holdingNear.org.slug)).toBe(NEAR_HOURS)
      expect(childSlugs(orgBody)).not.toContain(world.holdingBehind.org.slug)
      expect(childSlugs(orgBody)).not.toContain(world.holdingExcluded.sibling.org.slug)

      const scopes = await readScopes(holdingAgent, world.holdingHome.slug)
      expect(scopes.status, JSON.stringify(scopes.body)).toBe(200)
      const scopeBody = scopes.body as ScopeBody
      const scopeSlugs = scopeBody.nodes.map((row) => row.slug)
      expect(scopeSlugs).toEqual(
        expect.arrayContaining([
          world.holdingHome.slug,
          world.holdingDeepGroup.slug,
          world.holdingDeep.org.slug,
          world.holdingNear.org.slug,
        ]),
      )
      expect(scopeSlugs).not.toContain(world.holdingBehind.org.slug)
      const labels = scopeBody.nodes.map((row) => row.name)
      expect(labels).not.toContain(world.holdingDeep.unit.name)
      expect(labels).not.toContain(world.holdingNear.unit.name)
      expect(await snapshotCount([world.holdingNear.org.id, world.holdingDeep.org.id])).toBe(stored)

      await AppDataSource.getRepository(Org).update(world.holdingDeep.org.id, {
        deactivatedAt: new Date('2026-10-15T00:00:00.000Z'),
      })
      const afterOrg = await readHistory(holdingAgent, world.holdingHome.slug, {
        scopeKind: 'organization',
        scopeSlug: world.holdingHome.slug,
      })
      expect(afterOrg.status, JSON.stringify(afterOrg.body)).toBe(200)
      const afterOrgBody = afterOrg.body as HistoryBody
      expect(childSlugs(afterOrgBody)).not.toContain(world.holdingDeep.org.slug)
      expect(hoursOf(afterOrgBody.scope)).toBe(NEAR_HOURS)
      const afterGroup = await readHistory(holdingAgent, world.holdingHome.slug, {
        scopeKind: 'practiceGroup',
        scopeSlug: world.holdingDeepGroup.slug,
      })
      expect(afterGroup.status).toBe(404)
      const afterScopes = await readScopes(holdingAgent, world.holdingHome.slug)
      const afterSlugs = (afterScopes.body as ScopeBody).nodes.map((row) => row.slug)
      expect(afterSlugs).not.toContain(world.holdingDeep.org.slug)
      expect(afterSlugs).not.toContain(world.holdingDeepGroup.slug)
      expect(afterSlugs).toContain(world.holdingNear.org.slug)
    } finally {
      for (const row of closedLocations) {
        await locationRepo.update({ id: row.id }, { deactivatedAt: row.deactivatedAt })
      }
      await AppDataSource.getRepository(Org).update(world.holdingDeep.org.id, {
        deactivatedAt: null,
      })
      await restorePracticeSnapshot(savedNear)
      await restorePracticeSnapshot(savedDeep)
    }
  })

  it('keeps the shared graph denials for support, sibling, stakeholder, and the other investor', async () => {
    const region = await readScopes(r1Agent, world.r1.slug)
    const regionSlugs = (region.body as ScopeBody).nodes.map((row) => row.slug)
    expect(regionSlugs).toContain(world.r1p.org.slug)
    expect(regionSlugs).not.toContain(world.r2p.org.slug)

    const supportScopes = await readScopes(supportAgent, world.s.slug)
    expect(supportScopes.status).toBe(200)
    expect((supportScopes.body as ScopeBody).nodes).toEqual([])
    const supportHistory = await supportAgent
      .get('/api/vcp/kpi-history')
      .set('X-Org-Context', world.s.slug)
      .query({ months: 1, endMonth: CLOSED_MONTH })
    expect(supportHistory.status).toBe(404)

    const network = await readScopes(networkAgent, world.networkHome.slug)
    const networkSlugs = (network.body as ScopeBody).nodes.map((row) => row.slug)
    expect(networkSlugs).not.toContain(world.networkExcluded.sibling.org.slug)

    const investor = await readScopes(investorAgent, world.investor.slug)
    const investorSlugs = (investor.body as ScopeBody).nodes.map((row) => row.slug)
    expect(investorSlugs).toContain(world.held.org.slug)
    expect(investorSlugs).not.toContain(world.otherInvestorPractice.org.slug)

    const sourced = await readScopes(stakeholderAgent, world.stakeholderHome.slug)
    const sourcedSlugs = (sourced.body as ScopeBody).nodes.map((row) => row.slug)
    expect(sourcedSlugs).toEqual(
      expect.arrayContaining([world.stakeholderNear.org.slug, world.stakeholderDeep.org.slug]),
    )
    expect(sourcedSlugs).not.toContain(world.notSourced.org.slug)
    const switched = await readScopes(stakeholderAgent, world.stakeholderNetwork.slug)
    const switchedSlugs = (switched.body as ScopeBody).nodes.map((row) => row.slug)
    expect(switchedSlugs).not.toContain(world.notSourced.org.slug)
  })

  it('refuses an investor delete and a stakeholder-subtree write without changing mapping rows', async () => {
    async function snapshot(orgId: number) {
      const mapping = (await AppDataSource.query(
        `SELECT COUNT(*) AS n FROM cdr_adjustment_type_mapping WHERE org_id = ?`,
        [orgId],
      )) as Array<{ n: number | string }>
      const audit = (await AppDataSource.query(
        `SELECT COUNT(*) AS n FROM audit_log
          WHERE effective_org_id = ? AND action LIKE 'cdr_adjustment_type_mapping.%'`,
        [orgId],
      )) as Array<{ n: number | string }>
      const revision = (await AppDataSource.query(
        `SELECT current_revision AS currentRevision, recomputed_revision AS recomputedRevision
           FROM cdr_concession_mapping_revision WHERE org_id = ?`,
        [orgId],
      )) as Array<{ currentRevision: number | string; recomputedRevision: number | string }>
      return {
        mapping: Number(mapping[0]?.n ?? 0),
        audit: Number(audit[0]?.n ?? 0),
        revision,
      }
    }

    const investorId = world.investor.id
    const deepId = world.stakeholderDeep.org.id
    const investorBefore = await snapshot(investorId)
    const deepBefore = await snapshot(deepId)
    const investorDelete = await investorAgent
      .delete(`/api/cdr/adjustment-type-mappings/${generateSlug()}`)
      .set('X-Org-Context', world.investor.slug)
    expect(investorDelete.status).toBe(403)
    const stakeholderPut = await stakeholderAgent
      .put('/api/cdr/adjustment-type-mappings')
      .set('X-Org-Context', world.stakeholderDeep.org.slug)
      .send({ adjustmentType: 'STAKEHOLDER_TYPE', role: 'write_off' })
    expect(stakeholderPut.status).toBe(403)
    const stakeholderDelete = await stakeholderAgent
      .delete(`/api/cdr/adjustment-type-mappings/${generateSlug()}`)
      .set('X-Org-Context', world.stakeholderDeep.org.slug)
    expect(stakeholderDelete.status).toBe(403)
    expect(await snapshot(investorId)).toEqual(investorBefore)
    expect(await snapshot(deepId)).toEqual(deepBefore)
  })
})

function readHistory(
  agent: ReturnType<typeof request.agent>,
  context: string,
  query: { scopeKind: string; scopeSlug?: string },
) {
  return agent
    .get('/api/vcp/kpi-history')
    .set('X-Org-Context', context)
    .query({
      months: 1,
      endMonth: CLOSED_MONTH,
      includeBreakdown: 'true',
      nodes: historyNodes(context, query),
    })
}

function historyNodes(context: string, query: { scopeKind: string; scopeSlug?: string }): string {
  switch (query.scopeKind) {
    case 'practiceGroup':
      return query.scopeSlug === context ? 'root' : `network:${query.scopeSlug ?? ''}`
    case 'practice':
      return `practice:${query.scopeSlug ?? ''}`
    case 'location':
      return `loc:${query.scopeSlug ?? ''}`
    case 'operatingUnit':
      return `ou:${query.scopeSlug ?? ''}`
    case 'unattributed':
      return `unattributed:${query.scopeSlug ?? context}`
    default:
      return 'root'
  }
}

function readScopes(agent: ReturnType<typeof request.agent>, context: string) {
  return agent.get('/api/vcp/kpi-history/tree').set('X-Org-Context', context)
}

function hoursOf(scope: HistoryBody['scope']): number | null {
  return scope.values['vcp.hours-available']?.[0]?.value ?? null
}

function childSlugs(body: HistoryBody): Array<string | null> {
  return (body.breakdown ?? []).map((row) => row.slug)
}

function childHours(body: HistoryBody, slug: string): number | null {
  const child = (body.breakdown ?? []).find((row) => row.slug === slug)
  return child == null ? null : (child.values['vcp.hours-available']?.[0]?.value ?? null)
}

async function hops(fromId: number, toId: number, orgIds: number[]): Promise<number> {
  const edges = await AppDataSource.query<Array<{ sourceOrgId: number; targetOrgId: number }>>(
    `SELECT source_org_id AS sourceOrgId, target_org_id AS targetOrgId
       FROM org_relationship
      WHERE deactivated_at IS NULL AND source_org_id IN (?)`,
    [orgIds],
  )
  const allowed = new Set(orgIds)
  const next = new Map<number, number[]>()
  for (const edge of edges) {
    if (!allowed.has(edge.targetOrgId)) continue
    const list = next.get(edge.sourceOrgId) ?? []
    list.push(edge.targetOrgId)
    next.set(edge.sourceOrgId, list)
  }
  let frontier = [fromId]
  const seen = new Set(frontier)
  let depth = 0
  while (frontier.length > 0) {
    if (frontier.includes(toId)) return depth
    depth += 1
    const following: number[] = []
    for (const id of frontier) {
      for (const child of next.get(id) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        following.push(child)
      }
    }
    frontier = following
  }
  return -1
}

async function storeHours(orgId: number, hours: number): Promise<void> {
  await storePrimitives(orgId, -1, { hours })
}

type SavedPracticeSnapshot = {
  orgId: number
  primitives: Record<string, unknown> | null
}

async function capturePracticeSnapshot(orgId: number): Promise<SavedPracticeSnapshot> {
  const found = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).findOne({
    where: { orgId, locationId: -1, year: 2026, month: 10 },
  })
  return {
    orgId,
    primitives: found == null ? null : { ...(found.primitives as Record<string, unknown>) },
  }
}

async function restorePracticeSnapshot(saved: SavedPracticeSnapshot): Promise<void> {
  const repo = AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot)
  if (saved.primitives == null) {
    await repo.delete({ orgId: saved.orgId, locationId: -1, year: 2026, month: 10 })
    return
  }
  await storePrimitives(
    saved.orgId,
    -1,
    saved.primitives as Partial<ReturnType<typeof emptyMonthlyKpiPrimitives>>,
  )
}

async function storePrimitives(
  orgId: number,
  locationId: number,
  primitives: Partial<ReturnType<typeof emptyMonthlyKpiPrimitives>>,
): Promise<void> {
  const repo = AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot)
  const found = await repo.findOne({ where: { orgId, locationId, year: 2026, month: 10 } })
  const row = found ?? new RptOrgLocationMonthlyKpiSnapshot()
  row.orgId = orgId
  row.locationId = locationId
  row.year = 2026
  row.month = 10
  row.primitives = { ...emptyMonthlyKpiPrimitives(), ...primitives }
  row.computationVersion = KPI_HISTORY_COMPUTATION_VERSION
  row.definitionVersion = DEFINITION_VERSION
  row.computedAt = new Date('2026-10-31T12:00:00.000Z')
  await repo.save(row)
}

function percent2(numerator: number, denominator: number): number {
  return Math.round((numerator / denominator) * 10000) / 100
}

function valueOf(scope: HistoryBody['scope'], id: string): number | null {
  return scope.values[id]?.[0]?.value ?? null
}

function childValue(body: HistoryBody, slug: string, id: string): number | null {
  const child = (body.breakdown ?? []).find((row) => row.slug === slug)
  return child == null ? null : (child.values[id]?.[0]?.value ?? null)
}

async function snapshotCount(orgIds: number[]): Promise<number> {
  const rows = await AppDataSource.query<Array<{ n: string }>>(
    `SELECT COUNT(*) AS n FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
    [orgIds],
  )
  return Number(rows[0]?.n ?? 0)
}
