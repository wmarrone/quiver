import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { DEFINITION_VERSION, KPI_HISTORY_GROUPS } from '@quiver/definitions'
import {
  generateSlug,
  getKpiHistoryInputSchema,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_NOT_MEMBER_READ_ONLY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { RptOrgLocationMonthlyKpiSnapshot } from '../../../apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { ORG_NOT_MEMBER_READ_ONLY_DETAIL } from '../../../apps/api/src/mcp/mcpToolContract'
import { serializedToolResultLength } from '../../../apps/api/src/mcp/mcpToolResult'
import { evaluateMonthlyKpis } from '../../../apps/api/src/services/kpiHistory/evaluateMonthlyKpis'
import {
  KPI_HISTORY_ASSISTANT_MAX_CELLS,
  KPI_HISTORY_ASSISTANT_MAX_CHARS,
  KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE,
  countedKpiHistoryCells,
} from '../../../apps/api/src/services/kpiHistory/kpiHistoryPage'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../../../apps/api/src/services/kpiHistory/kpiHistoryVersions'
import { emptyMonthlyKpiPrimitives } from '../../../apps/api/src/services/kpiHistory/poolMonthlyKpiPrimitives'
import { parseOrgScopeNodeId } from '../../../apps/api/src/services/orgScope/buildOrgScopeTree'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  ASSISTANT_REDIRECT_ALLOW,
  connectAssistant,
  setAssistantFlag,
  type ConnectedAssistant,
} from '../helpers/assistantConnect'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import {
  cleanupWorld,
  INVESTOR,
  NETWORK,
  PORTFOLIO,
  PRACTICE,
  seedWorld,
  ZONE,
  type World,
} from '../helpers/rollupWorld'
import { seedOrg, seedRelationship } from '../seed'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode, refreshWithRefreshToken, revokeRefreshToken } = vi.hoisted(
  () => ({
    exchangeAuthorizationCode: vi.fn(),
    refreshWithRefreshToken: vi.fn(),
    revokeRefreshToken: vi.fn(),
  }),
)

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode, refreshWithRefreshToken, revokeRefreshToken }
})

const CLOSED_MONTH = '2026-10'
const historyInput = getKpiHistoryInputSchema(
  KPI_HISTORY_GROUPS.map((group) => group.id) as [string, ...string[]],
)
const NODE_ID =
  /^(?:root|granted|(?:network|practice|ou|loc|unattributed):[a-z0-9]+(?:-[a-z0-9]+)*)$/
const BANNED_KEYS = new Set([
  'id',
  'orgId',
  'patientId',
  'patientName',
  'email',
  'dateOfBirth',
  'dob',
])

type HistoryBody = {
  months: string[]
  scope: {
    kind: string
    nodeId: string
    slug: string | null
    values: Record<string, Array<{ value: number | null }>>
    yoy: Record<string, { value: number | null }>
    notes?: Record<string, string>
    includedPracticeCount?: number
  }
  breakdown?: HistoryBody['scope'][]
  adjustments?: Record<string, unknown>
  currentMonthComputedAt?: string | null
  page?: { nextCursor: string | null; totalUnits: number; returnedUnits: number }
  kpis?: Array<{ id: string; direction: string }>
  definitionVersion?: number
  computationVersion?: number
}

type TreeBody = {
  nodes: Array<{ id: string; kind: string; slug: string | null; name: string }>
  defaultSelection: string[]
}

describeDb('integration: assistant KPI history', () => {
  let world: World
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let practice: ConnectedAssistant
  let network: ConnectedAssistant
  let investor: ConnectedAssistant
  let region: ConnectedAssistant
  let support: ConnectedAssistant
  let stakeholder: ConnectedAssistant
  let rpcId = 0
  const extraOrgIds: number[] = []

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    world = await seedWorld()
    await grant(world.holdingNear.org.id)
    await setAssistantFlag(true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    signingKey = started.idTokenSigningKey
    practice = await connect(world.holdingNear.org.id, 'practice')
    network = await connect(world.holdingHome.id, 'network')
    investor = await connect(world.investor.id, 'investor')
    region = await connect(world.r1.id, 'region')
    support = await connect(world.s.id, 'support')
    stakeholder = await connect(world.stakeholderHome.id, 'stakeholder')
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    if (world != null && AppDataSource.isInitialized) {
      const orgIds = [...world.orgIds, ...extraOrgIds]
      await AppDataSource.query(
        `DELETE FROM assistant_oauth_grant WHERE user_id IN (SELECT id FROM user WHERE org_id IN (?))`,
        [orgIds],
      )
      await cleanupWorld(orgIds)
    }
    await settings?.release()
  })

  function connect(orgId: number, local: string, admin = true) {
    return connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.kpi.test`,
      { admin },
    )
  }

  async function mcp(who: ConnectedAssistant, name: string, args: Record<string, unknown>) {
    rpcId += 1
    return request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send({ jsonrpc: '2.0', id: rpcId, method: 'tools/call', params: { name, arguments: args } })
  }

  async function pages(
    who: ConnectedAssistant,
    args: Record<string, unknown>,
  ): Promise<HistoryBody[]> {
    const out: HistoryBody[] = []
    let cursor: string | undefined
    for (let guard = 0; guard < 800; guard += 1) {
      const res = await mcp(who, 'get_kpi_history', cursor == null ? args : { ...args, cursor })
      expect(res.body.result?.isError, JSON.stringify(res.body)).not.toBe(true)
      const body = res.body.result.structuredContent as HistoryBody
      out.push(body)
      const next = body.page?.nextCursor
      if (next == null) return out
      cursor = next
    }
    throw new Error('KPI history pages did not end')
  }

  function cookie(who: ConnectedAssistant, query: Record<string, string>) {
    return who.agent.get('/api/vcp/kpi-history').query(query)
  }

  it('matches the cookie body at a practice, a network, and an organization', async () => {
    await store(world.holdingNear.org.id, world.holdingNear.location.id, {
      closeClosedCount: 1,
      closeNewPatientCount: 2,
      revenueCents: 500,
    })
    await store(world.holdingNear.org.id, -1, {
      closeClosedCount: 1,
      closeNewPatientCount: 2,
      revenueCents: 500,
    })
    const variants = [
      {},
      { includeBreakdown: true },
      {
        nodes: [`practice:${world.holdingNear.org.slug}`, `practice:${world.holdingDeep.org.slug}`],
      },
    ] as Array<Record<string, unknown>>
    for (const who of [practice, network, investor]) {
      const tree = (await mcp(who, 'get_kpi_scope_tree', {})).body.result
        .structuredContent as TreeBody
      const visible = new Set(tree.nodes.map((node) => node.id))
      for (const args of variants) {
        const nodes = args.nodes as string[] | undefined
        const allowed = nodes == null || nodes.every((id) => visible.has(id))
        const home = await cookie(who, queryFrom(args))
        if (!allowed) {
          expect(home.status).toBe(404)
          const denied = await mcp(who, 'get_kpi_history', args)
          expect(denied.body.result?.structuredContent).toMatchObject({ status: 404 })
          continue
        }
        expect(home.status, JSON.stringify(home.body)).toBe(200)
        const merged = mergePages(await pages(who, args))
        expect(comparable(merged)).toEqual(comparable(home.body as HistoryBody))
      }
    }
  }, 180_000)

  it('pools a ratio instead of averaging the member rates', async () => {
    const sibling = await seedOrg(AppDataSource, {
      name: `KPI sibling ${generateSlug()}`,
      type: PRACTICE,
    })
    extraOrgIds.push(sibling.id)
    await seedRelationship(AppDataSource, {
      sourceOrgId: world.holdingHome.id,
      targetOrgId: sibling.id,
      context: PORTFOLIO,
    })
    const near = {
      closeClosedCount: 36,
      closeNewPatientCount: 112,
      existingPatients: 31,
      activeDatabase: 102,
    }
    const other = { existingPatients: 10, activeDatabase: 10 }
    await store(world.holdingNear.org.id, -1, near)
    await store(sibling.id, -1, other)
    const args = { months: 1, endMonth: CLOSED_MONTH, nodes: ['root'] }
    const home = await cookie(network, queryFrom(args))
    expect(home.status, JSON.stringify(home.body)).toBe(200)
    const merged = mergePages(await pages(network, args))
    const rate = merged.scope.values['vcp.existing-seen-rate']?.[0]?.value
    const pooled = evaluateMonthlyKpis(
      [
        { ...emptyMonthlyKpiPrimitives(), ...near },
        { ...emptyMonthlyKpiPrimitives(), ...other },
      ],
      { year: 2026, month: 10, openMonth: false },
    )['vcp.existing-seen-rate'].value
    const left = evaluateMonthlyKpis([{ ...emptyMonthlyKpiPrimitives(), ...near }], {
      year: 2026,
      month: 10,
      openMonth: false,
    })['vcp.existing-seen-rate'].value
    const right = evaluateMonthlyKpis([{ ...emptyMonthlyKpiPrimitives(), ...other }], {
      year: 2026,
      month: 10,
      openMonth: false,
    })['vcp.existing-seen-rate'].value
    expect(rate).toBe(pooled)
    expect(rate).toBe((home.body as HistoryBody).scope.values['vcp.existing-seen-rate']?.[0]?.value)
    expect(left).not.toBeNull()
    expect(right).not.toBeNull()
    expect(rate).not.toBe(((left ?? 0) + (right ?? 0)) / 2)
  })

  it('keeps the same tree and the same denials as the cookie session', async () => {
    const bare = await seedOrg(AppDataSource, {
      name: `KPI bare ${generateSlug()}`,
      type: PRACTICE,
    })
    extraOrgIds.push(bare.id)
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: bare.id },
      { enabled: false },
    )
    const denied = await connect(bare.id, 'bare')
    const missing = await mcp(denied, 'get_kpi_history', {})
    expect(missing.body.result?.isError).toBe(true)
    expect(missing.body.result?.structuredContent).toMatchObject({ status: 403 })
    const errorRows = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'assistant.mcp', actorUserId: denied.userId },
    })
    expect(errorRows).toBe(1)

    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: practice.userId, orgId: world.holdingNear.org.id },
      { nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('none')!.code },
    )
    try {
      const none = await mcp(practice, 'get_kpi_history', {})
      expect(none.body.result?.isError).toBe(true)
      expect(none.body.result?.structuredContent).toMatchObject({ status: 403 })
      const forbidden = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'AUTHZ_FORBIDDEN', actorUserId: practice.userId },
      })
      expect(forbidden).toBeGreaterThan(0)
    } finally {
      await AppDataSource.getRepository(UserOrgMembership).update(
        { userId: practice.userId, orgId: world.holdingNear.org.id },
        { nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code },
      )
    }

    for (const who of [region, support, stakeholder, investor, network]) {
      const tool = await mcp(who, 'get_kpi_scope_tree', {})
      const rest = await who.agent.get('/api/vcp/kpi-history/tree')
      expect(rest.status).toBe(200)
      expect(tool.body.result?.structuredContent).toEqual(rest.body)
    }
    const regionSlugs = slugs(await mcp(region, 'get_kpi_scope_tree', {}))
    expect(regionSlugs).toContain(world.r1p.org.slug)
    expect(regionSlugs).not.toContain(world.r2p.org.slug)
    const supportTree = await mcp(support, 'get_kpi_scope_tree', {})
    expect(supportTree.body.result?.structuredContent).toEqual({ nodes: [], defaultSelection: [] })
    const supportHistory = await mcp(support, 'get_kpi_history', {})
    expect(supportHistory.body.result?.isError).toBe(true)
    expect(supportHistory.body.result?.structuredContent).toMatchObject({ status: 404 })
    const investorSlugs = slugs(await mcp(investor, 'get_kpi_scope_tree', {}))
    expect(investorSlugs).toContain(world.deepPractice.org.slug)
    expect(investorSlugs).toContain(world.held.org.slug)
    expect(investorSlugs).not.toContain(world.otherInvestorPractice.org.slug)
    expect(investorSlugs).not.toContain(world.behindSupport.org.slug)
    const sourced = slugs(await mcp(stakeholder, 'get_kpi_scope_tree', {}))
    expect(sourced).toEqual(
      expect.arrayContaining([world.stakeholderNear.org.slug, world.stakeholderDeep.org.slug]),
    )
    const worklist = await stakeholder.agent
      .get('/api/financial/practice/worklist')
      .set('X-Org-Context', world.stakeholderNear.org.slug)
    expect(worklist.status).toBe(403)
    const cookieHistory = await cookie(stakeholder, { months: '1', endMonth: CLOSED_MONTH })
    expect(cookieHistory.status, JSON.stringify(cookieHistory.body)).toBe(200)
    const history = await mcp(stakeholder, 'get_kpi_history', {
      months: 1,
      endMonth: CLOSED_MONTH,
    })
    expect(history.body.result?.isError, JSON.stringify(history.body)).toBe(false)
    expect(comparable(history.body.result.structuredContent as HistoryBody)).toEqual(
      comparable(cookieHistory.body as HistoryBody),
    )
    const session = await stakeholder.agent
      .get('/api/me')
      .set('X-Org-Context', world.stakeholderNear.org.slug)
    expect(session.status, JSON.stringify(session.body)).toBe(200)
    expect(session.body.principal.canAccessPhi).toBe(false)
    const switchedHistory = await stakeholder.agent
      .get('/api/vcp/kpi-history')
      .query({ months: '1', endMonth: CLOSED_MONTH })
      .set('X-Org-Context', world.stakeholderNear.org.slug)
    expect(switchedHistory.status, JSON.stringify(switchedHistory.body)).toBe(200)
    expect((switchedHistory.body as HistoryBody).scope).toMatchObject({
      kind: 'practice',
      slug: world.stakeholderNear.org.slug,
      nodeId: `practice:${world.stakeholderNear.org.slug}`,
    })
    expect((switchedHistory.body as HistoryBody).months).toEqual(expect.any(Array))
    const acted = await mcp(stakeholder, 'get_kpi_history', {
      orgSlug: world.stakeholderNear.org.slug,
      months: 1,
      endMonth: CLOSED_MONTH,
    })
    expect(acted.body.result?.isError).toBe(true)
    expect(acted.body.result?.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })

    const unit = await AppDataSource.getRepository(OperatingUnit).findOne({
      where: { orgId: world.holdingNear.org.id },
    })
    expect(unit).not.toBeNull()
    const unitUser = await connect(world.holdingNear.org.id, 'units', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: unitUser.userId, orgId: world.holdingNear.org.id },
      { nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('units')!.code },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: unitUser.userId,
      orgId: world.holdingNear.org.id,
      operatingUnitId: unit!.id,
    })
    const unitTree = (await mcp(unitUser, 'get_kpi_scope_tree', {})).body.result
      .structuredContent as TreeBody
    const unitCookie = await unitUser.agent.get('/api/vcp/kpi-history/tree')
    expect(unitCookie.status).toBe(200)
    expect(unitTree).toEqual(unitCookie.body)
    expect(unitTree.nodes.some((node) => node.slug === world.holdingNear.location.slug)).toBe(true)
    expect(unitTree.nodes.some((node) => node.slug === world.holdingDeep.org.slug)).toBe(false)
    const outside = await cookie(unitUser, {
      nodes: `practice:${world.holdingDeep.org.slug}`,
      months: '1',
      endMonth: CLOSED_MONTH,
    })
    expect(outside.status).toBe(404)
    const sameMiss = await cookie(practice, {
      nodes: 'practice:notreal',
      months: '1',
      endMonth: CLOSED_MONTH,
    })
    expect(sameMiss.status).toBe(404)
    expect(outside.body).toEqual(sameMiss.body)
    const outsideTool = await mcp(unitUser, 'get_kpi_history', {
      nodes: [`practice:${world.holdingDeep.org.slug}`],
      months: 1,
      endMonth: CLOSED_MONTH,
    })
    expect(outsideTool.body.result?.structuredContent).toMatchObject({
      status: 404,
      problem: { title: outside.body.title, status: 404 },
    })
  }, 120_000)

  it('reads every listed node and uses one not-found body', async () => {
    for (const who of [practice, network]) {
      const tree = (await mcp(who, 'get_kpi_scope_tree', {})).body.result
        .structuredContent as TreeBody
      expect(tree.nodes.length).toBeGreaterThan(0)
      for (const node of tree.nodes) {
        const res = await cookie(who, { nodes: node.id, months: '1', endMonth: CLOSED_MONTH })
        expect(res.status, node.id).toBe(200)
        const tool = await mcp(who, 'get_kpi_history', {
          nodes: [node.id],
          months: 1,
          endMonth: CLOSED_MONTH,
        })
        expect(tool.body.result?.isError, node.id).not.toBe(true)
        for (const id of node.id.split(',')) expect(id).toMatch(NODE_ID)
        expect(parseOrgScopeNodeId(node.id)).toBe(node.id)
        expect(historyInput.safeParse({ nodes: [node.id] }).success).toBe(true)
      }
    }
    const practiceTree = (await mcp(practice, 'get_kpi_scope_tree', {})).body.result
      .structuredContent as TreeBody
    expect(practiceTree.nodes.some((node) => node.kind === 'operating_unit')).toBe(true)
    const missing = ['practice:notreal', 'network:notreal', 'loc:notreal', 'ou:notreal']
    const bodies: unknown[] = []
    for (const nodes of missing) {
      const res = await cookie(practice, { nodes, months: '1', endMonth: CLOSED_MONTH })
      expect(res.status).toBe(404)
      bodies.push(res.body)
    }
    expect(bodies[1]).toEqual(bodies[0])
    expect(bodies[2]).toEqual(bodies[0])
    expect(bodies[3]).toEqual(bodies[0])
    const projected = await mcp(practice, 'get_kpi_history', {
      nodes: [missing[0]],
      months: 1,
      endMonth: CLOSED_MONTH,
    })
    expect(projected.body.result?.structuredContent).toEqual({
      status: 404,
      problem: {
        type: (bodies[0] as { type: string }).type,
        title: (bodies[0] as { title: string }).title,
        status: 404,
      },
    })
    const second = await mcp(practice, 'get_kpi_history', {
      nodes: [missing[1]],
      months: 1,
      endMonth: CLOSED_MONTH,
    })
    expect(second.body.result?.structuredContent).toEqual(projected.body.result?.structuredContent)

    const lonely = await seedOrg(AppDataSource, {
      name: `KPI lonely ${generateSlug()}`,
      type: PRACTICE,
    })
    extraOrgIds.push(lonely.id)
    await grant(lonely.id)
    const location = new Location()
    location.orgId = lonely.id
    location.name = 'Lonely clinic'
    location.type = 'clinic'
    location.timeZone = ZONE
    location.internalCode = generateSlug()
    location.operatingUnitId = null
    location.deactivatedAt = null
    await AppDataSource.getRepository(Location).save(location)
    const who = await connect(lonely.id, 'lonely')
    const lonelyTree = (await mcp(who, 'get_kpi_scope_tree', {})).body.result
      .structuredContent as TreeBody
    expect(lonelyTree.nodes.some((node) => node.kind === 'operating_unit')).toBe(false)
    expect(JSON.stringify(lonelyTree)).not.toMatch(/Unassigned|create an operating unit/i)
  })

  it('keeps tool keys free of numeric identifiers', async () => {
    const tree = await mcp(practice, 'get_kpi_scope_tree', {})
    const history = await mcp(practice, 'get_kpi_history', { months: 1, endMonth: CLOSED_MONTH })
    for (const body of [
      tree.body.result?.structuredContent,
      history.body.result?.structuredContent,
    ]) {
      expect(numericId(body)).toBeNull()
      for (const nodeId of nodeIds(body)) {
        for (const id of nodeId.split(',')) expect(id).toMatch(NODE_ID)
      }
    }
    const legend = (history.body.result?.structuredContent as HistoryBody).kpis ?? []
    expect(legend.find((entry) => entry.id === 'vcp.existing-seen-rate')?.direction).toBe('neutral')
  })

  it('pages a deep tree inside the caps and records the slowest breakdown page', async () => {
    const root = await seedOrg(AppDataSource, {
      name: `KPI deep ${generateSlug()}`,
      type: INVESTOR,
    })
    extraOrgIds.push(root.id)
    await grant(root.id)
    let parent = root
    for (let level = 0; level < 3; level += 1) {
      const networkOrg = await seedOrg(AppDataSource, {
        name: `KPI net ${level} ${generateSlug()}`,
        type: NETWORK,
      })
      extraOrgIds.push(networkOrg.id)
      await seedRelationship(AppDataSource, {
        sourceOrgId: parent.id,
        targetOrgId: networkOrg.id,
        context: PORTFOLIO,
      })
      parent = networkOrg
    }
    for (let index = 0; index < 20; index += 1) {
      const org = await seedOrg(AppDataSource, {
        name: `KPI site ${index} ${generateSlug()}`,
        type: PRACTICE,
      })
      extraOrgIds.push(org.id)
      await seedRelationship(AppDataSource, {
        sourceOrgId: parent.id,
        targetOrgId: org.id,
        context: PORTFOLIO,
      })
      const unit = new OperatingUnit()
      unit.orgId = org.id
      unit.name = `Unit ${index}`
      unit.code = null
      unit.deactivatedAt = null
      const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)
      const location = new Location()
      location.orgId = org.id
      location.name = `Clinic ${index}`
      location.type = 'clinic'
      location.timeZone = ZONE
      location.internalCode = generateSlug()
      location.operatingUnitId = savedUnit.id
      location.deactivatedAt = null
      await AppDataSource.getRepository(Location).save(location)
    }
    const who = await connect(root.id, 'deep')
    const tree = (await mcp(who, 'get_kpi_scope_tree', {})).body.result
      .structuredContent as TreeBody
    const depth = maxDepth(tree)
    expect(depth).toBeGreaterThanOrEqual(3)
    expect(tree.nodes.filter((node) => node.kind === 'practice').length).toBeGreaterThanOrEqual(20)

    const worst = { ms: 0, cells: 0, chars: 0, scopes: 0 }
    for (const months of [1, 13]) {
      for (const includeCurrentMonth of [false, true]) {
        let cursor: string | undefined
        for (let guard = 0; guard < 200; guard += 1) {
          const started = Date.now()
          const res = await mcp(who, 'get_kpi_history', {
            months,
            includeBreakdown: true,
            includeCurrentMonth,
            kpiIds: ['vcp.revenue-cents'],
            ...(cursor == null ? {} : { cursor }),
          })
          const elapsed = Date.now() - started
          expect(res.body.result?.isError, JSON.stringify(res.body)).not.toBe(true)
          expect(elapsed).toBeLessThanOrEqual(8_000)
          const page = res.body.result.structuredContent as HistoryBody
          const cells = countedKpiHistoryCells(page)
          const chars = serializedToolResultLength(page)
          const scopes = scopesOn(page)
          expect(cells).toBeLessThanOrEqual(KPI_HISTORY_ASSISTANT_MAX_CELLS)
          expect(chars).toBeLessThanOrEqual(KPI_HISTORY_ASSISTANT_MAX_CHARS)
          expect(scopes).toBeLessThanOrEqual(KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE)
          if (elapsed >= worst.ms) {
            worst.ms = elapsed
            worst.cells = cells
            worst.chars = chars
            worst.scopes = scopes
          }
          const next = page.page?.nextCursor
          if (next == null) break
          cursor = next
        }
      }
    }
    expect(worst.scopes).toBeGreaterThan(0)
    console.info(
      `AC10b worst page ms=${worst.ms} cells=${worst.cells} chars=${worst.chars} scopes=${worst.scopes}`,
    )

    const full = await pages(who, { months: 240, includeBreakdown: true })
    const seenUnits = new Map<string, number>()
    const countUnit = (key: string) => seenUnits.set(key, (seenUnits.get(key) ?? 0) + 1)
    for (const page of full) {
      expect(countedKpiHistoryCells(page)).toBeLessThanOrEqual(KPI_HISTORY_ASSISTANT_MAX_CELLS)
      expect(serializedToolResultLength(page)).toBeLessThanOrEqual(KPI_HISTORY_ASSISTANT_MAX_CHARS)
      expect(scopesOn(page)).toBeLessThanOrEqual(KPI_HISTORY_ASSISTANT_MAX_SCOPES_PER_PAGE)
      for (const id of Object.keys(page.scope.values)) countUnit(`primary:${id}`)
      for (const row of page.breakdown ?? []) {
        for (const id of Object.keys(row.values)) countUnit(`breakdown:${row.nodeId}:${id}`)
      }
      for (const section of Object.keys(page.adjustments ?? {})) {
        if (section !== 'otherTypeCount') countUnit(`adjustment:${section}`)
      }
    }
    for (const [key, count] of seenUnits) expect(count, key).toBe(1)
    for (const section of ['revenue', 'atp', 'privateAtp', 'tpaFit', 'tpaAddl']) {
      expect(seenUnits.get(`adjustment:${section}`)).toBe(1)
    }
    expect(full[0]?.page?.totalUnits).toBeGreaterThanOrEqual(KPI_HISTORY_GROUPS.length + 5)
    const unpaged = await cookie(who, { months: '240', includeBreakdown: 'true' })
    expect(unpaged.status, JSON.stringify(unpaged.body)).toBe(200)
    expect(comparable(mergePages(full))).toEqual(comparable(unpaged.body as HistoryBody))
  }, 480_000)

  it('rejects a changed cursor and audits the chosen scope', async () => {
    const first = await pages(network, {
      pageSize: undefined,
      months: 1,
      endMonth: CLOSED_MONTH,
      includeBreakdown: true,
    })
    expect(first.length).toBeGreaterThan(0)
    const paged = await mcp(network, 'get_kpi_history', {
      months: 1,
      endMonth: CLOSED_MONTH,
      includeBreakdown: true,
      nodes: [`practice:${world.holdingNear.org.slug}`, `loc:${world.holdingNear.location.slug}`],
    })
    expect(paged.body.result?.isError).not.toBe(true)
    const row = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: network.userId },
      order: { id: 'DESC' },
    })
    expect(row?.details).toMatchObject({
      mcpTool: 'get_kpi_history',
      kpiScopeKind: 'practice',
      kpiNodeCount: 1,
    })
    expect(JSON.stringify(row?.details)).not.toContain(world.holdingNear.org.slug)
    const apiRows = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'assistant.api', actorUserId: network.userId },
    })
    expect(apiRows).toBe(0)

    const two = await mcp(network, 'get_kpi_history', {
      months: 1,
      endMonth: CLOSED_MONTH,
      nodes: [`practice:${world.holdingNear.org.slug}`, `practice:${world.holdingDeep.org.slug}`],
    })
    expect(two.body.result?.isError, JSON.stringify(two.body)).not.toBe(true)
    const pooled = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: network.userId },
      order: { id: 'DESC' },
    })
    expect(pooled?.details).toMatchObject({ kpiScopeKind: 'pooled', kpiNodeCount: 2 })

    const before = await tableCounts()
    await mcp(network, 'get_kpi_history', { months: 1, endMonth: CLOSED_MONTH })
    expect(await tableCounts()).toEqual(before)

    const networkTree = (await mcp(network, 'get_kpi_scope_tree', {})).body.result
      .structuredContent as TreeBody
    const chainNodes = networkTree.nodes
      .filter((node) => node.kind === 'practice')
      .slice(0, 2)
      .map((node) => node.id)
    expect(chainNodes).toHaveLength(2)
    const chain = await mcp(network, 'get_kpi_history', {
      months: 240,
      includeBreakdown: true,
      nodes: chainNodes,
    })
    expect(chain.body.result?.isError, JSON.stringify(chain.body)).not.toBe(true)
    const chainCursor = (chain.body.result?.structuredContent as HistoryBody).page?.nextCursor
    expect(chainCursor).toEqual(expect.any(String))
    const permuted = await mcp(network, 'get_kpi_history', {
      months: 240,
      includeBreakdown: true,
      nodes: [...chainNodes].reverse(),
      cursor: chainCursor,
    })
    expect(permuted.body.result?.isError).toBe(true)
    expect(permuted.body.result?.structuredContent).toMatchObject({ status: 400 })
    const malformed = await mcp(network, 'get_kpi_history', { cursor: 'bad cursor' })
    expect(malformed.body.result?.isError).toBe(true)
    expect(malformed.body.result?.structuredContent).toEqual({
      error:
        'get_kpi_history accepts only orgSlug, nodes, months, endMonth, includeCurrentMonth, includeBreakdown, kpiIds, domain, kpiClass, and cursor',
    })
  })

  it('acts as a member organization and refuses one the caller cannot act as', async () => {
    const chosen = await mcp(investor, 'get_kpi_history', {
      orgSlug: world.investor.slug,
      months: 1,
      endMonth: CLOSED_MONTH,
    })
    expect(chosen.body.result?.isError, JSON.stringify(chosen.body)).not.toBe(true)
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: investor.userId },
      order: { id: 'DESC' },
    })
    expect(audit?.details).toMatchObject({ actingOrgSource: 'chosen', mcpTool: 'get_kpi_history' })
    const home = await cookie(investor, { months: '1', endMonth: CLOSED_MONTH })
    expect(comparable(chosen.body.result.structuredContent as HistoryBody)).toEqual(
      comparable(home.body as HistoryBody),
    )
    const mine = await mcp(network, 'list_my_orgs', {})
    const readable = await mcp(network, 'list_practices', {})
    expect(readable.body.result?.isError, JSON.stringify(readable.body)).not.toBe(true)
    const memberSlugs = new Set(
      ((mine.body.result?.structuredContent as { orgs?: Array<{ slug: string }> }).orgs ?? []).map(
        (org) => org.slug,
      ),
    )
    const readableSlug = (
      (readable.body.result?.structuredContent as { practices?: Array<{ slug: string }> })
        .practices ?? []
    ).find((practice) => !memberSlugs.has(practice.slug))?.slug
    expect(readableSlug).toEqual(expect.any(String))
    const unread = await mcp(network, 'get_kpi_scope_tree', { orgSlug: readableSlug })
    expect(unread.body.result?.structuredContent).toEqual({
      type: ORG_NOT_MEMBER_READ_ONLY,
      status: 403,
      detail: ORG_NOT_MEMBER_READ_ONLY_DETAIL,
      slug: readableSlug,
      readable: true,
    })
    const unknown = await mcp(investor, 'get_kpi_history', { orgSlug: generateSlug() })
    expect(unknown.body.result?.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })
    const opened = await mcp(investor, 'get_kpi_history', {
      orgSlug: world.investor.slug,
      months: 240,
    })
    expect(opened.body.result?.isError, JSON.stringify(opened.body)).not.toBe(true)
    const pageCursor = (opened.body.result?.structuredContent as HistoryBody).page?.nextCursor
    expect(pageCursor).toEqual(expect.any(String))
    const gone = await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: investor.userId, orgId: world.investor.id },
      { deactivatedAt: new Date('2026-11-01T00:00:00.000Z') },
    )
    expect(gone.affected).toBe(1)
    try {
      const next = await mcp(investor, 'get_kpi_history', {
        orgSlug: world.investor.slug,
        months: 240,
        cursor: pageCursor,
      })
      const leaked = next.body.result?.structuredContent as
        | { months?: unknown; scope?: unknown }
        | undefined
      expect(leaked?.months).toBeUndefined()
      expect(leaked?.scope).toBeUndefined()
      expect(
        next.status === 401 || next.body.result?.isError === true || next.body.error != null,
      ).toBe(true)
    } finally {
      await AppDataSource.getRepository(UserOrgMembership).update(
        { userId: investor.userId, orgId: world.investor.id },
        { deactivatedAt: null },
      )
    }
  })
})

async function tableCounts(): Promise<Map<string, number>> {
  const rows = (await AppDataSource.query(
    `SELECT TABLE_NAME AS name FROM information_schema.tables
     WHERE table_schema = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`,
  )) as Array<Record<string, unknown>>
  const counts = new Map<string, number>()
  for (const row of rows) {
    const name = String(Object.values(row)[0] ?? '')
    if (!/^[a-z0-9_]+$/.test(name)) continue
    if (name === 'audit_log' || name === 'rate_limit_hit') continue
    const counted = (await AppDataSource.query(`SELECT COUNT(*) AS n FROM \`${name}\``)) as Array<
      Record<string, unknown>
    >
    counts.set(name, Number(Object.values(counted[0] ?? {})[0] ?? 0))
  }
  return counts
}

function queryFrom(args: Record<string, unknown>): Record<string, string> {
  const query: Record<string, string> = {}
  if (Array.isArray(args.nodes)) query.nodes = (args.nodes as string[]).join(',')
  if (typeof args.months === 'number') query.months = String(args.months)
  if (typeof args.endMonth === 'string') query.endMonth = args.endMonth
  if (args.includeBreakdown === true) query.includeBreakdown = 'true'
  if (args.includeCurrentMonth === true) query.includeCurrentMonth = 'true'
  if (Array.isArray(args.kpiIds)) query.kpiId = (args.kpiIds as string[]).join(',')
  return query
}

function comparable(body: HistoryBody): unknown {
  const copy = structuredClone(body) as HistoryBody
  delete copy.page
  delete copy.kpis
  delete copy.definitionVersion
  delete copy.computationVersion
  return copy
}

function mergePages(pages: HistoryBody[]): HistoryBody {
  const first = pages[0]
  if (first == null) throw new Error('no pages')
  const scope = {
    ...first.scope,
    values: {} as HistoryBody['scope']['values'],
    yoy: {} as HistoryBody['scope']['yoy'],
  }
  const breakdown = new Map<string, HistoryBody['scope']>()
  const adjustments: Record<string, unknown> = {}
  for (const page of pages) {
    Object.assign(scope.values, page.scope.values)
    Object.assign(scope.yoy, page.scope.yoy)
    if (page.scope.notes != null) scope.notes = { ...scope.notes, ...page.scope.notes }
    for (const row of page.breakdown ?? []) {
      const existing = breakdown.get(row.nodeId)
      if (existing == null) {
        breakdown.set(row.nodeId, { ...row, values: { ...row.values }, yoy: { ...row.yoy } })
      } else {
        Object.assign(existing.values, row.values)
        Object.assign(existing.yoy, row.yoy)
        if (row.notes != null) existing.notes = { ...existing.notes, ...row.notes }
      }
    }
    for (const [key, value] of Object.entries(page.adjustments ?? {})) adjustments[key] = value
  }
  return {
    months: first.months,
    scope,
    ...(breakdown.size === 0 ? {} : { breakdown: [...breakdown.values()] }),
    ...(Object.keys(adjustments).length === 0 ? {} : { adjustments }),
    ...(first.currentMonthComputedAt === undefined
      ? {}
      : { currentMonthComputedAt: first.currentMonthComputedAt }),
  }
}

function scopesOn(body: HistoryBody): number {
  const primary = Object.keys(body.scope.values).length > 0 || body.adjustments != null
  return (primary ? 1 : 0) + (body.breakdown?.length ?? 0)
}

function slugs(res: { body: { result?: { structuredContent?: TreeBody } } }): Array<string | null> {
  return (res.body.result?.structuredContent?.nodes ?? []).map((node) => node.slug)
}

function maxDepth(tree: TreeBody): number {
  const parents = new Map(tree.nodes.map((node) => [node.id, node]))
  let deepest = 0
  for (const node of tree.nodes) {
    let depth = 0
    let parent = (node as { parentId?: string | null }).parentId
    const seen = new Set<string>()
    while (parent != null && !seen.has(parent)) {
      seen.add(parent)
      depth += 1
      parent = (parents.get(parent) as { parentId?: string | null } | undefined)?.parentId ?? null
    }
    deepest = Math.max(deepest, depth)
  }
  return deepest
}

function numericId(value: unknown, key?: string): string | null {
  if (key === 'orgId') return key
  if ((key === 'id' || key === 'orgId') && typeof value === 'number') return key
  if (key != null && key !== 'id' && BANNED_KEYS.has(key)) return key
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = numericId(item)
      if (found != null) return found
    }
    return null
  }
  if (value != null && typeof value === 'object') {
    for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) {
      const found = numericId(child, childKey)
      if (found != null) return found
    }
  }
  return null
}

function nodeIds(value: unknown): string[] {
  const found: string[] = []
  const walk = (current: unknown) => {
    if (Array.isArray(current)) {
      for (const item of current) walk(item)
      return
    }
    if (current == null || typeof current !== 'object') return
    for (const [key, child] of Object.entries(current as Record<string, unknown>)) {
      if (key === 'nodeId' && typeof child === 'string') found.push(child)
      else walk(child)
    }
  }
  walk(value)
  return found
}

async function grant(orgId: number): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  for (const featureKey of [
    'vcp.planner',
    'financial.dashboard.practice',
    'financial.dashboard.portfolio',
  ] as const) {
    const existing = await repo.findOne({ where: { orgId, roleKey: 'org_admin', featureKey } })
    if (existing != null) continue
    const row = new OrgFeatureGrant()
    row.orgId = orgId
    row.roleKey = 'org_admin'
    row.featureKey = featureKey
    row.enabled = true
    await repo.save(row)
  }
}

async function store(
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
