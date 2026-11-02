import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import type { Request, Response } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type FeatureKey,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { Location } from '../../../apps/api/src/entities/Location'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { LocationTagAssignment } from '../../../apps/api/src/entities/LocationTagAssignment'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import type { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { UNRESTRICTED_NONCLINICAL_SCOPE } from '../../../apps/api/src/services/authz/resolveNonclinicalScope'
import { loadFinancialCatalog } from '../../../apps/api/src/services/financial/financialCatalog'
import { wallPartsInZone } from '../../../apps/api/src/services/financial/locationMonthWindow'
import { resolveFinancialDashboardScope } from '../../../apps/api/src/services/financial/financialDashboardScope'
import { createVcpPlannerActualsService } from '../../../apps/api/src/services/vcp/vcpPlannerActualsService'
import { createVcpPlannerBreakoutService } from '../../../apps/api/src/services/vcp/vcpPlannerBreakoutService'
import { VcpOrgRollupService } from '../../../apps/api/src/services/vcp/vcpOrgRollupService'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'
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

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_SERVICE = ORG_TYPE_BY_KEY.get('support_service')!.code
const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const SUPPORT = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

const ZONE = 'America/Chicago'
const P_CENTS = 11_100
const Q_CENTS = 22_200

const PORTFOLIO_PATHS = [
  '/api/financial/portfolio/month-to-date',
  '/api/financial/portfolio/forecast',
  '/api/financial/portfolio/worklist',
  '/api/financial/portfolio/ledger',
  '/api/financial/portfolio/opportunity-visits',
] as const

type Site = {
  org: Org
  location: Location
  unit: OperatingUnit
  tag: LocationTag
  patientSlug: string
  patientName: string
}

type Caller = { email: string }

type World = {
  orgIds: number[]
  r1: Org
  n: Org
  s: Org
  r1p: Site
  r2p: Site
  p: Site
  q: Site
  y: Org
  r1User: Caller
  nUser: Caller
  sUser: Caller
}

describeDb('integration: forward practice rollup scope', () => {
  let world: World
  let app: Express
  let idTokenSigningKey: KeyLike
  let r1Agent: ReturnType<typeof request.agent>
  let nAgent: ReturnType<typeof request.agent>
  let sAgent: ReturnType<typeof request.agent>

  beforeAll(async () => {
    world = await seedWorld()
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
    r1Agent = await login(world.r1User)
    nAgent = await login(world.nUser)
    sAgent = await login(world.sUser)
  })

  afterAll(async () => {
    if (world != null) await cleanupWorld(world.orgIds)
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

  it('effective org N: resolvePracticeOrgs is P and not the stakeholder practice Y', async () => {
    const rollup = await new VcpOrgRollupService(AppDataSource).resolvePracticeOrgs(world.n.id)
    expect(rollup).toEqual({ orgIds: [world.p.org.id], orgSlugs: [world.p.org.slug] })
    expect(rollup.orgIds).not.toContain(world.y.id)
  })

  it('effective org R1: a sibling practiceSlug is 404 on the portfolio routes', async () => {
    for (const path of PORTFOLIO_PATHS) {
      const res = await r1Agent.get(path).query({ practiceSlug: world.r2p.org.slug })
      expectProblem(
        res,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
        world.r2p.org.name,
      )
    }
  })

  it('effective org N: Q practiceSlug is 404 on the portfolio routes', async () => {
    for (const path of PORTFOLIO_PATHS) {
      const res = await nAgent.get(path).query({ practiceSlug: world.q.org.slug })
      expectProblem(
        res,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
        world.q.org.name,
      )
    }
  })

  it('effective org R1: its own practice slug is 200 on portfolio month-to-date', async () => {
    const res = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ practiceSlug: world.r1p.org.slug })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.locations.map((row: { locationSlug: string }) => row.locationSlug)).toContain(
      world.r1p.location.slug,
    )
  })

  it('effective org R1: a sibling location, operating unit, and tag are 404 on the dashboard and planner', async () => {
    const dashboard = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ locationId: world.r2p.location.id })
    expectProblem(
      dashboard,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const unit = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ operatingUnitSlug: world.r2p.unit.slug })
    expectProblem(
      unit,
      'Operating unit not found',
      'operatingUnitSlug is not part of this practice rollup',
      world.r2p.org.name,
    )

    const tag = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ tagSlug: world.r2p.tag.slug })
    expectProblem(
      tag,
      'Location tag not found',
      'tagSlug is not part of this practice rollup',
      world.r2p.org.name,
    )

    const plannerLocation = await r1Agent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', locationId: world.r2p.location.id })
    expectProblem(
      plannerLocation,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const plannerUnit = await r1Agent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', operatingUnitSlug: world.r2p.unit.slug })
    expectProblem(
      plannerUnit,
      'Operating unit not found',
      'operatingUnitSlug is not part of this practice rollup',
      world.r2p.org.name,
    )

    const plannerTag = await r1Agent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', tagSlug: world.r2p.tag.slug })
    expectProblem(
      plannerTag,
      'Location tag not found',
      'tagSlug is not part of this practice rollup',
      world.r2p.org.name,
    )
  })

  it('effective org N: Q locationId is 404 on the dashboard and planner', async () => {
    const dashboard = await nAgent
      .get('/api/financial/portfolio/month-to-date')
      .query({ locationId: world.q.location.id })
    expectProblem(
      dashboard,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.q.org.name,
    )

    const planner = await nAgent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', locationId: world.q.location.id })
    expectProblem(
      planner,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.q.org.name,
    )
  })

  it('effective org R1: its own location, operating unit, and tag are not 404', async () => {
    const checks: Array<Record<string, string | number>> = [
      { locationId: world.r1p.location.id },
      { operatingUnitSlug: world.r1p.unit.slug },
      { tagSlug: world.r1p.tag.slug },
    ]
    for (const query of checks) {
      const dashboard = await r1Agent.get('/api/financial/portfolio/month-to-date').query(query)
      expect(dashboard.status, JSON.stringify(dashboard.body)).toBe(200)
      const planner = await r1Agent
        .get('/api/vcp/planner/actuals')
        .query({ horizon: 'T3', ...query })
      expect(planner.status, JSON.stringify(planner.body)).toBe(200)
    }
  })

  it('effective org R1: a sibling locationId is 404 on portfolio worklist, ledger, and opportunity-visits', async () => {
    const worklist = await r1Agent.get('/api/financial/portfolio/worklist').query({
      kind: 'undelivered-devices',
      locationId: world.r2p.location.id,
    })
    expectProblem(
      worklist,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const ledger = await r1Agent.get('/api/financial/portfolio/ledger').query({
      kind: 'invoiced',
      locationId: world.r2p.location.id,
    })
    expectProblem(
      ledger,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const visits = await r1Agent
      .get('/api/financial/portfolio/opportunity-visits')
      .query({ locationId: world.r2p.location.id })
    expectProblem(
      visits,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )
  })

  it('effective org R1: the portfolio worklist includes R1P and excludes R2P', async () => {
    const res = await r1Agent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(res.status).toBe(200)
    const slugs = patientSlugs(res.body)
    expect(slugs).toContain(world.r1p.patientSlug)
    expect(slugs).not.toContain(world.r2p.patientSlug)
  })

  it('effective org N: the portfolio worklist includes P and excludes Q', async () => {
    const res = await nAgent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(res.status).toBe(200)
    const slugs = patientSlugs(res.body)
    expect(slugs).toContain(world.p.patientSlug)
    expect(slugs).not.toContain(world.q.patientSlug)
  })

  it('effective org N: portfolio month-to-date invoiced total is P and not Q', async () => {
    const res = await nAgent.get('/api/financial/portfolio/month-to-date')
    expect(res.status).toBe(200)
    expect(res.body.totals.invoicedCents).toBe(String(P_CENTS))
    expect(res.body.totals.invoicedCents).not.toBe(String(P_CENTS + Q_CENTS))
  })

  it('effective org R1: catalog, dashboard scope, actuals, and breakout exclude the sibling', async () => {
    await expectMembership(world.r1.id, [world.r1p], [world.r2p.org.slug])
  })

  it('effective org N: catalog, dashboard scope, actuals, and breakout include P and exclude Q', async () => {
    await expectMembership(world.n.id, [world.p], [world.q.org.slug])
  })

  it('effective org R1: an allowed portfolio worklist read is audited without the patient name', async () => {
    const before = await worklistAudits(world.r1.id)
    const denied = await r1Agent
      .get('/api/financial/portfolio/worklist')
      .query({ practiceSlug: world.r2p.org.slug })
    expect(denied.status).toBe(404)
    expect(await worklistAudits(world.r1.id)).toBe(before)

    const allowed = await r1Agent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(allowed.status).toBe(200)

    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'financial_dashboard.worklist.read', effectiveOrgId: world.r1.id },
      order: { id: 'DESC' },
      take: 1,
    })
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows[0]!.details)).not.toContain(world.r1p.patientName)
    expect(await worklistAudits(world.r1.id)).toBe(before + 1)
  })

  it('effective org S: unscoped month-to-date is an empty 200', async () => {
    const res = await sAgent.get('/api/financial/portfolio/month-to-date')
    expect(res.status).toBe(200)
    expect(res.body.locations).toEqual([])
    const body = JSON.stringify(res.body)
    expect(body).not.toContain(world.p.org.slug)
    expect(body).not.toContain(world.q.org.slug)
  })
})

function issuedInCurrentCivilMonth(): Date {
  const wall = wallPartsInZone(new Date(), ZONE)
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day, 12, 0, 0))
}

function patientSlugs(body: { items?: Array<{ patientSlug?: string }> }): string[] {
  return (body.items ?? [])
    .map((row) => row.patientSlug)
    .filter((slug): slug is string => slug != null)
}

function expectProblem(
  res: request.Response,
  title: string,
  detail: string,
  hiddenName: string,
): void {
  expect(res.status).toBe(404)
  expect(res.body).toMatchObject({ title, detail })
  expect(JSON.stringify(res.body)).not.toContain(hiddenName)
}

async function worklistAudits(effectiveOrgId: number): Promise<number> {
  return AppDataSource.getRepository(AuditLog).count({
    where: { action: 'financial_dashboard.worklist.read', effectiveOrgId },
  })
}

async function expectMembership(
  focusOrgId: number,
  included: Site[],
  excludedSlugs: string[],
): Promise<void> {
  const rollup = new VcpOrgRollupService(AppDataSource)
  const catalog = await loadFinancialCatalog(AppDataSource, rollup, focusOrgId, new Date())
  expect(catalog.orgIds).toEqual(included.map((site) => site.org.id))

  for (const site of included) {
    const allowed = await resolveFinancialDashboardScope({
      req: { query: { practiceSlug: site.org.slug } } as unknown as Request,
      res: problemSink().res,
      dataSource: AppDataSource,
      rollupService: rollup,
      effectiveOrgId: focusOrgId,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
    })
    expect(allowed.ok).toBe(true)
    if (allowed.ok) expect(allowed.focusOrgId).toBe(site.org.id)
  }

  for (const slug of excludedSlugs) {
    const sink = problemSink()
    const denied = await resolveFinancialDashboardScope({
      req: { query: { practiceSlug: slug } } as unknown as Request,
      res: sink.res,
      dataSource: AppDataSource,
      rollupService: rollup,
      effectiveOrgId: focusOrgId,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
    })
    expect(denied).toEqual({ ok: false })
    expect(sink.sent).toMatchObject({
      status: 404,
      body: {
        title: 'Practice not found',
        detail: 'practiceSlug is not part of this practice rollup',
      },
    })
  }

  const actuals = await createVcpPlannerActualsService(AppDataSource).getActuals(focusOrgId, 'T3')
  expect(actuals.practiceOrgSlugs).toEqual(included.map((site) => site.org.slug))
  expect(excludedSlugs.every((slug) => !actuals.practiceOrgSlugs.includes(slug))).toBe(true)

  const breakout = await createVcpPlannerBreakoutService(AppDataSource).getBreakout(
    focusOrgId,
    'T3',
    null,
  )
  const practiceSlugs = breakout.nodes
    .filter((node) => node.kind === 'practice')
    .map((node) => node.slug)
  expect(practiceSlugs).toEqual(expect.arrayContaining(included.map((site) => site.org.slug)))
  for (const slug of excludedSlugs) {
    expect(practiceSlugs).not.toContain(slug)
  }
}

function problemSink(): {
  res: Response
  sent: { status?: number; body?: { title?: string; detail?: string } }
} {
  const sent: { status?: number; body?: { title?: string; detail?: string } } = {}
  const res = {
    status(code: number) {
      sent.status = code
      return this
    },
    type() {
      return this
    },
    json(body: { title?: string; detail?: string }) {
      sent.body = body
      return this
    },
  }
  return { res: res as unknown as Response, sent }
}

async function seedWorld(): Promise<World> {
  const label = generateSlug()
  const sys = await seedOrg(AppDataSource, { name: `Rollup ${label} sys`, type: 0 })
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

  const h = await seedOrg(AppDataSource, { name: `Rollup ${label} holding`, type: NETWORK })
  const r1 = await seedOrg(AppDataSource, { name: `Rollup ${label} region one`, type: NETWORK })
  const r2 = await seedOrg(AppDataSource, { name: `Rollup ${label} region two`, type: NETWORK })
  const n = await seedOrg(AppDataSource, { name: `Rollup ${label} network`, type: NETWORK })
  const s = await seedOrg(AppDataSource, { name: `Rollup ${label} support`, type: SUPPORT_SERVICE })
  const m = await seedOrg(AppDataSource, { name: `Rollup ${label} other network`, type: NETWORK })

  const r1p = await seedSite(`R1 practice ${label}`, 33_300, 'Quinlan North')
  const r2p = await seedSite(`R2 practice ${label}`, 44_400, 'Sibling West')
  const p = await seedSite(`P practice ${label}`, P_CENTS, 'Portfolio East')
  const q = await seedSite(`Q practice ${label}`, Q_CENTS, 'Tenant South')
  const y = await seedOrg(AppDataSource, { name: `Y practice ${label}`, type: PRACTICE })

  const links = [
    seedRelationship(AppDataSource, { sourceOrgId: h.id, targetOrgId: r1.id, context: HOLDING }),
    seedRelationship(AppDataSource, { sourceOrgId: h.id, targetOrgId: r2.id, context: HOLDING }),
    seedRelationship(AppDataSource, {
      sourceOrgId: r1.id,
      targetOrgId: r1p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, {
      sourceOrgId: r2.id,
      targetOrgId: r2p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, {
      sourceOrgId: n.id,
      targetOrgId: p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, { sourceOrgId: s.id, targetOrgId: p.org.id, context: SUPPORT }),
    seedRelationship(AppDataSource, { sourceOrgId: s.id, targetOrgId: q.org.id, context: SUPPORT }),
    seedRelationship(AppDataSource, {
      sourceOrgId: m.id,
      targetOrgId: q.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, { sourceOrgId: n.id, targetOrgId: y.id, context: STAKEHOLDER }),
  ]
  await Promise.all(links)

  for (const orgId of [r1.id, n.id, s.id]) {
    await grant(orgId, 'financial.dashboard.practice')
    await grant(orgId, 'financial.dashboard.portfolio')
    await grant(orgId, 'vcp.planner')
  }

  const r1User = await seedCaller(r1.id, 'r1')
  const nUser = await seedCaller(n.id, 'n')
  const sUser = await seedCaller(s.id, 's')

  return {
    orgIds: [
      sys.id,
      h.id,
      r1.id,
      r2.id,
      n.id,
      s.id,
      m.id,
      r1p.org.id,
      r2p.org.id,
      p.org.id,
      q.org.id,
      y.id,
    ],
    r1,
    n,
    s,
    r1p,
    r2p,
    p,
    q,
    y,
    r1User,
    nUser,
    sUser,
  }
}

async function seedCaller(orgId: number, local: string): Promise<Caller> {
  const domain = `${generateSlug()}.rollup-${local}.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const email = `${local}@${domain}`
  await seedUser(AppDataSource, { orgId, email, isAdmin: true })
  return { email }
}

async function grant(orgId: number, featureKey: FeatureKey): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const existing = await repo.findOne({ where: { orgId, roleKey: 'org_admin', featureKey } })
  if (existing == null) {
    const row = new OrgFeatureGrant()
    row.orgId = orgId
    row.roleKey = 'org_admin'
    row.featureKey = featureKey
    row.enabled = true
    await repo.save(row)
    return
  }
  if (!existing.enabled) {
    existing.enabled = true
    await repo.save(existing)
  }
}

async function seedSite(name: string, cents: number, patientName: string): Promise<Site> {
  const org = await seedOrg(AppDataSource, { name, type: PRACTICE, isHipaaCe: true })
  const run = new CdrIngestionRun()
  run.orgId = org.id
  run.importMechanism = 2
  run.sourceRef = 'practice-rollup-scope'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = org.id
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  const unit = new OperatingUnit()
  unit.orgId = org.id
  unit.name = `${name} unit`
  unit.code = null
  unit.deactivatedAt = null
  const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)

  const location = new Location()
  location.orgId = org.id
  location.name = `${name} clinic`
  location.type = 'clinic'
  location.timeZone = ZONE
  location.internalCode = generateSlug()
  location.operatingUnitId = savedUnit.id
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)

  const tag = new LocationTag()
  tag.orgId = org.id
  tag.name = `${name} tag`
  tag.deactivatedAt = null
  const savedTag = await AppDataSource.getRepository(LocationTag).save(tag)
  const assignment = new LocationTagAssignment()
  assignment.locationTagId = savedTag.id
  assignment.locationId = savedLocation.id
  await AppDataSource.getRepository(LocationTagAssignment).save(assignment)

  const [givenName, familyName] = patientName.split(' ')
  const patient = new CdrPatient()
  patient.orgId = org.id
  patient.sourceCaptureId = savedCap.id
  patient.givenName = givenName ?? patientName
  patient.familyName = familyName ?? 'Rollup'
  patient.displayFullName = patientName
  patient.ehrSystem = null
  patient.ehrId = null
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)

  const invoice = new CdrInvoice()
  invoice.orgId = org.id
  invoice.patientId = savedPatient.id
  invoice.locationId = savedLocation.id
  invoice.sourceCaptureId = savedCap.id
  invoice.status = null
  invoice.issuedAt = issuedInCurrentCivilMonth()
  invoice.totalAmountCents = String(cents)
  invoice.deactivatedAt = null
  const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)

  const line = new CdrLineItem()
  line.orgId = org.id
  line.invoiceId = savedInvoice.id
  line.sourceCaptureId = savedCap.id
  line.description = 'Fixture hearing aid'
  line.typeCode = 'HAID'
  line.quantity = '1'
  line.totalAmountCents = String(cents)
  line.deliveredAt = null
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)

  return {
    org,
    location: savedLocation,
    unit: savedUnit,
    tag: savedTag,
    patientSlug: savedPatient.slug,
    patientName,
  }
}

async function cleanupWorld(orgIds: number[]): Promise<void> {
  if (!AppDataSource.isInitialized || orgIds.length === 0) return
  await AppDataSource.query(
    `DELETE h FROM rpt_location_monthly_hours h
     INNER JOIN location l ON l.id = h.location_id
     WHERE l.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE a FROM rpt_provider_location_assignment a
     INNER JOIN location l ON l.id = a.location_id
     WHERE l.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE a FROM location_tag_assignment a
     INNER JOIN location_tag t ON t.id = a.location_tag_id
     WHERE t.org_id IN (?)`,
    [orgIds],
  )
  for (const table of [
    'cdr_line_item',
    'cdr_invoice',
    'cdr_patient',
    'cdr_source_capture',
    'cdr_ingestion_run',
    'location',
    'operating_unit',
    'location_tag',
  ]) {
    await AppDataSource.query(`DELETE FROM ${table} WHERE org_id IN (?)`, [orgIds])
  }
}
