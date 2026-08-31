import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrManagedCarePlan } from '../../entities/CdrManagedCarePlan'
import { CdrReferralSource } from '../../entities/CdrReferralSource'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { CdrTag } from '../../entities/CdrTag'
import { Org } from '../../entities/Org'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createCdrRouter } from '../../routes/cdr'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

function makeTestApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const p = getPrincipal()
    if (p != null) {
      ;(req as express.Request & { principal?: Principal }).principal = p
    }
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: AppDataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    }),
  )
  return app
}

function operatorForOrg(org: Org): Principal {
  return testPrincipal({
    userId: 1,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    orgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
    isCrossOrg: true,
    canAccessPhi: true,
  })
}

async function makePracticeOrg(name: string): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = 2
  o.isHipaaCe = true
  o.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(o)
}

async function makeCapture(orgId: number, kind: string, ehrRecordId: string): Promise<CdrSourceCapture> {
  const runRepo = AppDataSource.getRepository(CdrIngestionRun)
  const ingest = new CdrIngestionRun()
  ingest.orgId = orgId
  ingest.slug = generateSlug()
  ingest.importMechanism = 2
  ingest.sourceRef = 'test'
  ingest.startedAt = new Date()
  ingest.status = 'succeeded'
  await runRepo.save(ingest)

  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.slug = generateSlug()
  cap.firstRunId = ingest.id
  cap.lastRunId = ingest.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = kind
  cap.ehrRecordId = ehrRecordId
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = { id: ehrRecordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  return AppDataSource.getRepository(CdrSourceCapture).save(cap)
}

describeOrSkip('GET /api/cdr/ehr-lists (set QUIVER_INTEGRATION_DB=1, MySQL required)', () => {
  let orgA: Org
  let orgB: Org
  let principal: Principal
  let app: express.Express

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    await AppDataSource.runMigrations()
    orgA = await makePracticeOrg(`EHR lists A ${generateSlug()}`)
    orgB = await makePracticeOrg(`EHR lists B ${generateSlug()}`)
    principal = operatorForOrg(orgA)
    app = makeTestApp(() => principal)
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('lists harvested catalogs for the effective org, including inactive, without numeric id', async () => {
    const tagCap = await makeCapture(orgA.id, 'tag', 'tag-1')
    const inactiveTag = new CdrTag()
    inactiveTag.orgId = orgA.id
    inactiveTag.slug = generateSlug()
    inactiveTag.sourceCaptureId = tagCap.id
    inactiveTag.ehrSystem = 1
    inactiveTag.ehrId = 'tag-1'
    inactiveTag.name = 'Closed VIP'
    inactiveTag.color = '#008000'
    inactiveTag.tagType = 'Patient'
    inactiveTag.verified = true
    inactiveTag.deactivatedAt = new Date('2024-01-01T00:00:00.000Z')
    await AppDataSource.getRepository(CdrTag).save(inactiveTag)

    const otherCap = await makeCapture(orgB.id, 'tag', 'other-tag')
    const otherTag = new CdrTag()
    otherTag.orgId = orgB.id
    otherTag.slug = generateSlug()
    otherTag.sourceCaptureId = otherCap.id
    otherTag.ehrSystem = 1
    otherTag.ehrId = 'other-tag'
    otherTag.name = 'Other org tag'
    otherTag.tagType = 'Patient'
    otherTag.verified = false
    otherTag.deactivatedAt = null
    await AppDataSource.getRepository(CdrTag).save(otherTag)

    const planCap = await makeCapture(orgA.id, 'managed_care_plan', 'plan-1')
    const plan = new CdrManagedCarePlan()
    plan.orgId = orgA.id
    plan.slug = generateSlug()
    plan.sourceCaptureId = planCap.id
    plan.ehrSystem = 1
    plan.ehrId = 'plan-1'
    plan.name = 'TruHearing Gold'
    plan.managedCareProviderName = 'TruHearing'
    plan.managedCareProviderEhrId = 'th-1'
    plan.deactivatedAt = new Date('2024-02-01T00:00:00.000Z')
    await AppDataSource.getRepository(CdrManagedCarePlan).save(plan)

    const parentCap = await makeCapture(orgA.id, 'referral_source', '10')
    const parent = new CdrReferralSource()
    parent.orgId = orgA.id
    parent.slug = generateSlug()
    parent.sourceCaptureId = parentCap.id
    parent.ehrSystem = 1
    parent.ehrId = '10'
    parent.name = 'ZZZ parent'
    parent.parentEhrId = null
    parent.deactivatedAt = null
    await AppDataSource.getRepository(CdrReferralSource).save(parent)

    const childCap = await makeCapture(orgA.id, 'referral_source', '20')
    const child = new CdrReferralSource()
    child.orgId = orgA.id
    child.slug = generateSlug()
    child.sourceCaptureId = childCap.id
    child.ehrSystem = 1
    child.ehrId = '20'
    child.name = 'AAA child'
    child.parentEhrId = '10'
    child.deactivatedAt = null
    await AppDataSource.getRepository(CdrReferralSource).save(child)

    const res = await request(app).get('/api/cdr/ehr-lists').expect(200)
    const body = res.body as {
      tags: Array<Record<string, unknown>>
      managedCarePlans: Array<Record<string, unknown>>
      referralSources: Array<Record<string, unknown>>
    }

    expect(body.tags.some((r) => r.slug === inactiveTag.slug && r.deactivatedAt != null)).toBe(true)
    expect(body.tags.some((r) => r.name === 'Other org tag')).toBe(false)
    expect(body.tags.every((r) => !('id' in r))).toBe(true)

    expect(
      body.managedCarePlans.some(
        (r) => r.slug === plan.slug && r.deactivatedAt != null && r.managedCareProviderName === 'TruHearing',
      ),
    ).toBe(true)
    expect(body.managedCarePlans.every((r) => !('id' in r))).toBe(true)

    const refSlugs = body.referralSources.map((r) => r.slug)
    expect(refSlugs.indexOf(parent.slug)).toBeGreaterThanOrEqual(0)
    expect(refSlugs.indexOf(child.slug)).toBeGreaterThan(refSlugs.indexOf(parent.slug))
    const childRow = body.referralSources.find((r) => r.slug === child.slug)
    expect(childRow?.parentName).toBe('ZZZ parent')
    expect(body.referralSources.every((r) => !('id' in r))).toBe(true)
  })

  it('does not leak org A catalogs when effective org is B', async () => {
    principal = operatorForOrg(orgB)
    const res = await request(app).get('/api/cdr/ehr-lists').expect(200)
    const body = res.body as { tags: Array<{ name: string }> }
    expect(body.tags.some((r) => r.name === 'Closed VIP')).toBe(false)
    expect(body.tags.some((r) => r.name === 'Other org tag')).toBe(true)
  })
})
