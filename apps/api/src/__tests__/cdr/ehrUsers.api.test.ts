import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { generateSlug, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createCdrRouter } from '../../routes/cdr'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import { seedMembershipForUser } from '../../services/users/UserOrgMembershipService'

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

function adminPrincipal(
  userId: number,
  orgId: number,
  orgSlug: string,
  orgType: number,
): Principal {
  return testPrincipal({
    userId,
    orgId,
    orgSlug,
    isAdmin: true,
    isProvider: false,
    roleKeys: roleKeysForUser(orgType, false, true, false),
    orgType,
    effectiveOrgId: orgId,
    effectiveOrgSlug: orgSlug,
    effectiveOrgType: orgType,
    isCrossOrg: false,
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

async function makeEhrUser(orgId: number, email: string, isProvider = false): Promise<CdrEhrUser> {
  const runRepo = AppDataSource.getRepository(CdrIngestionRun)
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'test'
  run.startedAt = new Date()
  run.status = 'running'
  await runRepo.save(run)

  const capRepo = AppDataSource.getRepository(CdrSourceCapture)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.slug = generateSlug()
  cap.firstRunId = run.id
  cap.lastRunId = run.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'ehr_user'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = 'c'.repeat(64)
  cap.hashVersion = 1
  cap.rawPayload = { id: cap.ehrRecordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  await capRepo.save(cap)

  const staff = new CdrEhrUser()
  staff.orgId = orgId
  staff.slug = generateSlug()
  staff.sourceCaptureId = cap.id
  staff.ehrSystem = 1
  staff.ehrId = cap.ehrRecordId
  staff.givenName = 'Test'
  staff.familyName = 'Staff'
  staff.fullName = 'Test Staff'
  staff.email = email
  staff.isProvider = isProvider
  staff.isProviderOverridden = false
  staff.deactivatedAt = null
  return AppDataSource.getRepository(CdrEhrUser).save(staff)
}

describeOrSkip('CDR EHR users admin API (set QUIVER_INTEGRATION_DB=1, MySQL required)', () => {
  let practiceOrg: Org
  let admin: User
  let principal: Principal
  let app: express.Express

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    await AppDataSource.runMigrations()
    practiceOrg = await makePracticeOrg(`EHR users ${generateSlug()}`)
    admin = new User()
    admin.email = `admin-${generateSlug()}@example.com`
    admin.firstName = 'Admin'
    admin.lastName = 'User'
    admin.orgId = practiceOrg.id
    admin.isAdmin = true
    admin.isProvider = false
    admin.cognitoSub = null
    admin.deactivatedAt = null
    await AppDataSource.getRepository(User).save(admin)
    await seedMembershipForUser(AppDataSource.manager, admin)
    principal = adminPrincipal(admin.id, practiceOrg.id, practiceOrg.slug, practiceOrg.type)
    app = makeTestApp(() => principal)
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('lists EHR users for practice org', async () => {
    const staff = await makeEhrUser(practiceOrg.id, `staff-${generateSlug()}@example.com`, true)
    const res = await request(app).get('/api/cdr/ehr-users').expect(200)
    const body = res.body as Array<{ slug: string; isProvider: boolean }>
    expect(body.some((r) => r.slug === staff.slug && r.isProvider === true)).toBe(true)
  })

  it('patches isProvider and sets override flag', async () => {
    const staff = await makeEhrUser(practiceOrg.id, `patch-${generateSlug()}@example.com`, false)
    const res = await request(app)
      .patch(`/api/cdr/ehr-users/${staff.slug}`)
      .send({ isProvider: true })
      .expect(200)
    expect(res.body.isProvider).toBe(true)
    expect(res.body.isProviderOverridden).toBe(true)

    const refreshed = await AppDataSource.getRepository(CdrEhrUser).findOneBy({ id: staff.id })
    expect(refreshed?.isProvider).toBe(true)
    expect(refreshed?.isProviderOverridden).toBe(true)
  })

  it('links membership by email on patch', async () => {
    const email = `link-${generateSlug()}@example.com`
    const staff = await makeEhrUser(practiceOrg.id, email, false)
    const u = new User()
    u.email = email
    u.firstName = 'Linked'
    u.lastName = 'User'
    u.orgId = practiceOrg.id
    u.isAdmin = false
    u.isProvider = false
    u.cognitoSub = null
    u.deactivatedAt = null
    await AppDataSource.getRepository(User).save(u)
    await seedMembershipForUser(AppDataSource.manager, u)

    await request(app)
      .patch(`/api/cdr/ehr-users/${staff.slug}`)
      .send({ isProvider: true })
      .expect(200)

    const mem = await AppDataSource.getRepository(UserOrgMembership).findOneBy({
      userId: u.id,
      orgId: practiceOrg.id,
    })
    expect(mem?.cdrEhrUserId).toBe(staff.id)
  })
})
