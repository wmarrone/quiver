import cookieParser from 'cookie-parser'
import express from 'express'
import session from 'express-session'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { STUB_WORKFLOW_DEFINITION_SLUGS } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrSourceCapture } from '../../entities/CdrSourceCapture'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { WorkflowAccessGrant } from '../../entities/WorkflowAccessGrant'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { WORKFLOW_AUDIT_ACTIONS } from '../../audit/workflowAuditActions'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createGuestRouter } from '../../routes/guest'
import { createWorkflowsRouter } from '../../routes/workflows'
import { createTypeOrmSessionStore } from '../../session/typeOrmSessionStore'
import { getGuestSessionCookieName, getSessionCookieName } from '../../config/env'
import { sessionCookieConfig } from '../../app'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import { generateSlug, roleKeysForUser } from '@quiver/types'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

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
    canAccessPhi: true,
  })
}

async function makeOrg(name: string, type: number): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = false
  o.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(o)
}

async function makeUser(orgId: number): Promise<User> {
  const u = new User()
  u.email = `guest-test-${generateSlug()}@ex.com`
  u.firstName = 'G'
  u.lastName = 'T'
  u.orgId = orgId
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

async function enableGuestFeature(orgId: number): Promise<void> {
  const row = AppDataSource.getRepository(OrgFeatureGrant).create({
    orgId,
    roleKey: 'practice_manager',
    featureKey: 'guest-workflow-access',
    enabled: true,
  })
  await AppDataSource.getRepository(OrgFeatureGrant).save(row)
}

async function makeCdrPatient(
  orgId: number,
  opts: { dateOfBirth: string; phone: string },
): Promise<CdrPatient> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'guest-knowledge-test'
  run.startedAt = new Date()
  run.status = 'running'
  await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.slug = generateSlug()
  cap.firstRunId = run.id
  cap.lastRunId = run.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'patient'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = 'd'.repeat(64)
  cap.hashVersion = 1
  cap.rawPayload = { id: cap.ehrRecordId }
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.slug = generateSlug()
  patient.sourceCaptureId = cap.id
  patient.ehrSystem = 1
  patient.ehrId = cap.ehrRecordId
  patient.givenName = 'Pat'
  patient.familyName = 'Patient'
  patient.displayFullName = 'Pat Patient'
  patient.dateOfBirth = opts.dateOfBirth
  patient.phone = opts.phone
  patient.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

function guestSidFromResponse(res: { headers: { [key: string]: unknown } }): string | undefined {
  const raw = res.headers['set-cookie']
  if (raw == null) return undefined
  const cookies = Array.isArray(raw) ? raw : [raw]
  const name = getGuestSessionCookieName()
  const row = cookies.find((c) => typeof c === 'string' && c.startsWith(`${name}=`))
  return typeof row === 'string' ? row.split(';')[0] : undefined
}

function makeTestApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.use(express.json())
  app.use(cookieParser())
  const store = createTypeOrmSessionStore(AppDataSource)
  const guestSession = session({
    name: getGuestSessionCookieName(),
    store,
    secret: 'integration-test-guest-secret-32chars!!',
    resave: false,
    rolling: true,
    saveUninitialized: false,
    cookie: { ...sessionCookieConfig, maxAge: 60_000 },
  })
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use((req, _res, next) => {
    const p = getPrincipal()
    if (p != null) {
      req.principal = p
    }
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/workflows', createWorkflowsRouter(AppDataSource))
  app.use('/guest', guestSession, createGuestRouter(AppDataSource))
  app.use('/api/me', (_req, res) => {
    if (_req.principal == null) {
      res.status(401).json({ error: 'auth_required' })
      return
    }
    res.status(200).json({ ok: true })
  })
  return app
}

async function createAndIssue(
  agent: ReturnType<typeof request.agent>,
  opts: {
    verificationPolicy?: string
    definitionSlug?: string
    subjectPatientSlug?: string
    items?: Array<{ definitionSlug: string; isRequired?: boolean }>
  } = {},
): Promise<{ slug: string; rawToken: string; grantId: number; itemIds: number[] }> {
  const createRes = await agent
    .post('/api/workflows/assignments')
    .send({
      recipientName: 'Test Recipient',
      recipientEmail: 'recipient@example.com',
      verificationPolicy: opts.verificationPolicy ?? 'none',
      ...(opts.subjectPatientSlug != null ? { subjectPatientSlug: opts.subjectPatientSlug } : {}),
      items: opts.items ?? [
        { definitionSlug: opts.definitionSlug ?? STUB_WORKFLOW_DEFINITION_SLUGS.consulting },
      ],
    })
    .expect(201)

  const slug = createRes.body.slug as string
  const itemIds = (createRes.body.items as Array<{ id: number }>).map((i) => i.id)

  const grantRes = await agent
    .post(`/api/workflows/assignments/${slug}/grants`)
    .send({ sendEmail: false })
    .expect(201)

  const rawToken = new URL(grantRes.body.devLinkUrl as string).searchParams.get('t')!
  const grantId = grantRes.body.grantId as number
  return { slug, rawToken, grantId, itemIds }
}

describeOrSkip('guest workflow platform', () => {
  let org: Org
  let user: User
  let principal: Principal
  let agent: ReturnType<typeof request.agent>

  beforeEach(async () => {
    // Grant responses include the magic-link URL only when QUIVER_ENV is dev or test.
    // CI does not set it. The guest cookie must not be Secure, or supertest drops it.
    vi.stubEnv('QUIVER_ENV', 'test')
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
    await AppDataSource.query(
      "DELETE FROM `rate_limit_hit` WHERE `limit_key` LIKE 'guest-claim:%' OR `limit_key` LIKE 'guest-verify:%'",
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    org = await makeOrg(`Guest Test Org ${generateSlug()}`, 2)
    user = await makeUser(org.id)
    await enableGuestFeature(org.id)
    principal = adminPrincipal(user.id, org.id, org.slug, org.type)
    agent = request.agent(makeTestApp(() => principal))
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy()
    }
  })

  it('creates assignment, issues grant, guest claims and completes packet', async () => {
    const { rawToken, itemIds } = await createAndIssue(agent)
    const itemId = itemIds[0]!

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.items).toHaveLength(1)

    const item = await guestAgent.get(`/guest/items/${itemId}`).expect(200)
    expect(item.body.definition.slug).toBe(STUB_WORKFLOW_DEFINITION_SLUGS.consulting)

    await guestAgent.put(`/guest/items/${itemId}/response`).send({ answers: {} }).expect(200)

    const submit = await guestAgent.post(`/guest/items/${itemId}/submit`).expect(200)
    expect(submit.body.packetComplete).toBe(true)

    const auditRows = await AppDataSource.getRepository(AuditLog).find({
      where: { action: WORKFLOW_AUDIT_ACTIONS.ITEM_SUBMITTED },
      order: { createdAt: 'DESC' },
      take: 10,
    })
    expect(auditRows.some((r) => r.actorOrgId === org.id)).toBe(true)
    expect(auditRows.some((r) => r.resourceId === itemId)).toBe(true)
  })

  it('uses distinct cookie names for operator vs guest sessions', () => {
    expect(getSessionCookieName()).not.toBe(getGuestSessionCookieName())
  })

  it('returns uniform response for invalid grant token', async () => {
    const guestAgent = request.agent(makeTestApp(() => undefined))
    const res = await guestAgent
      .post('/guest/claim')
      .send({ token: 'totally-invalid-token' })
      .expect(400)
    expect(res.body.type).toBe('/problems/guest-link-invalid')
  })

  it('rejects guest session cookie on /api routes', async () => {
    const { rawToken } = await createAndIssue(agent)
    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)
    await guestAgent.get('/api/me').expect(401)
    await guestAgent.get('/api/workflows/assignments').expect(401)
  })

  it('gates PHI items until guest verifies', async () => {
    const patient = await makeCdrPatient(org.id, {
      dateOfBirth: '1985-06-01',
      phone: '+16145559999',
    })
    const { rawToken, itemIds } = await createAndIssue(agent, {
      verificationPolicy: 'knowledge_and_otp',
      definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.intake,
      subjectPatientSlug: patient.slug,
    })
    const itemId = itemIds[0]!
    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const blocked = await guestAgent.get(`/guest/items/${itemId}`).expect(403)
    expect(blocked.body.type).toBe('/problems/guest-verification-required')

    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.items[0].gated).toBe(true)
  })

  it('does not gate PHI items when verification policy is none', async () => {
    const { rawToken, itemIds } = await createAndIssue(agent, {
      verificationPolicy: 'none',
      definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.intake,
    })
    const itemId = itemIds[0]!
    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.verified).toBe(true)
    expect(packet.body.items[0].gated).toBe(false)

    await guestAgent.get(`/guest/items/${itemId}`).expect(200)
    const submit = await guestAgent.post(`/guest/items/${itemId}/submit`).expect(200)
    expect(submit.body.submitted).toBe(true)

    const packetReads = await AppDataSource.getRepository(AuditLog).find({
      where: { action: WORKFLOW_AUDIT_ACTIONS.PACKET_READ },
      order: { createdAt: 'DESC' },
      take: 10,
    })
    expect(packetReads.some((r) => r.actorOrgId === org.id)).toBe(true)
    const itemReads = await AppDataSource.getRepository(AuditLog).find({
      where: { action: WORKFLOW_AUDIT_ACTIONS.ITEM_READ, resourceId: itemId },
      order: { createdAt: 'DESC' },
      take: 5,
    })
    expect(itemReads.length).toBeGreaterThan(0)
    const itemRead = itemReads[0]!
    expect(itemRead.details).toEqual(
      expect.objectContaining({
        assignmentSlug: packet.body.assignmentSlug,
        itemId,
        isPhi: true,
      }),
    )
  })

  it('audits staff item response reads and denies without PHI access', async () => {
    const { slug, rawToken, itemIds } = await createAndIssue(agent, {
      verificationPolicy: 'none',
      definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.intake,
    })
    const itemId = itemIds[0]!
    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)
    await guestAgent.post(`/guest/items/${itemId}/submit`).expect(200)

    const ok = await agent.get(`/api/workflows/assignments/${slug}/items/${itemId}/response`)
    expect(ok.status).toBe(200)
    expect(ok.body.isPhi).toBe(true)

    const readEvents = await AppDataSource.getRepository(AuditLog).find({
      where: { action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_READ },
      order: { createdAt: 'DESC' },
      take: 10,
    })
    expect(readEvents.some((e) => e.details && JSON.stringify(e.details).includes(slug))).toBe(true)
    const responseRow = await AppDataSource.getRepository(WorkflowResponse).findOne({
      where: { workflowAssignmentItemId: itemId },
    })
    expect(responseRow).not.toBeNull()
    expect(readEvents.some((e) => e.resourceId === responseRow!.id)).toBe(true)

    const noPhi = adminPrincipal(user.id, org.id, org.slug, org.type)
    noPhi.canAccessPhi = false
    const deniedAgent = request.agent(makeTestApp(() => noPhi))
    const denied = await deniedAgent.get(
      `/api/workflows/assignments/${slug}/items/${itemId}/response`,
    )
    expect(denied.status).toBe(403)
  })

  it('rejects knowledge verification policy without a subject patient', async () => {
    const res = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'No Patient',
        recipientEmail: 'np@example.com',
        verificationPolicy: 'knowledge',
        items: [{ definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting }],
      })
      .expect(400)
    expect(res.body.detail ?? res.body.title).toMatch(/subject patient/i)
  })

  it('patches subject patient on a draft knowledge assignment', async () => {
    const first = await makeCdrPatient(org.id, {
      dateOfBirth: '1991-02-02',
      phone: '+16145550001',
    })
    const second = await makeCdrPatient(org.id, {
      dateOfBirth: '1992-03-03',
      phone: '+16145550002',
    })
    const createRes = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Draft Patient',
        recipientEmail: 'draft-pat@example.com',
        verificationPolicy: 'knowledge',
        subjectPatientSlug: first.slug,
        items: [{ definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting }],
      })
      .expect(201)
    const slug = createRes.body.slug as string
    expect(createRes.body.subjectPatientSlug).toBe(first.slug)

    const patched = await agent
      .patch(`/api/workflows/assignments/${slug}`)
      .send({ subjectPatientSlug: second.slug })
      .expect(200)
    expect(patched.body.subjectPatientSlug).toBe(second.slug)

    const issued = await createAndIssue(agent, {
      verificationPolicy: 'knowledge',
      subjectPatientSlug: first.slug,
    })
    await agent
      .patch(`/api/workflows/assignments/${issued.slug}`)
      .send({ subjectPatientSlug: second.slug })
      .expect(400)
  })

  it('verifies knowledge factors against the assignment subject patient', async () => {
    const patient = await makeCdrPatient(org.id, {
      dateOfBirth: '1990-01-15',
      phone: '+16145551234',
    })
    const { rawToken, itemIds } = await createAndIssue(agent, {
      verificationPolicy: 'knowledge',
      definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.intake,
      subjectPatientSlug: patient.slug,
    })
    const itemId = itemIds[0]!
    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const blocked = await guestAgent.get(`/guest/items/${itemId}`).expect(403)
    expect(blocked.body.type).toBe('/problems/guest-verification-required')

    await guestAgent
      .post('/guest/verify')
      .send({ dateOfBirth: '1990-01-01', phoneLastFour: '1234' })
      .expect(403)

    await guestAgent
      .post('/guest/verify')
      .send({ dateOfBirth: '1990-01-15', phoneLastFour: '1234' })
      .expect(200)

    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.verified).toBe(true)
    expect(packet.body.items[0].gated).toBe(false)
    await guestAgent.get(`/guest/items/${itemId}`).expect(200)
  })

  it('regenerates the guest session id on claim', async () => {
    const first = await createAndIssue(agent)
    const guestAgent = request.agent(makeTestApp(() => undefined))
    const claim1 = await guestAgent.post('/guest/claim').send({ token: first.rawToken }).expect(200)
    const sid1 = guestSidFromResponse(claim1)
    expect(sid1).toBeTruthy()

    const second = await createAndIssue(agent)
    const claim2 = await guestAgent
      .post('/guest/claim')
      .send({ token: second.rawToken })
      .expect(200)
    const sid2 = guestSidFromResponse(claim2)
    expect(sid2).toBeTruthy()
    expect(sid2).not.toBe(sid1)
  })

  it('returns uniform response for revoked grant', async () => {
    const { rawToken, grantId } = await createAndIssue(agent)
    const grantRow = await AppDataSource.getRepository(WorkflowAccessGrant).findOne({
      where: { id: grantId },
    })
    if (grantRow == null) throw new Error('grant missing')
    grantRow.revokedAt = new Date()
    await AppDataSource.getRepository(WorkflowAccessGrant).save(grantRow)

    const guestAgent = request.agent(makeTestApp(() => undefined))
    const res = await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(400)
    expect(res.body.type).toBe('/problems/guest-link-invalid')
  })

  it('sends reminder without revoking grant and re-issue revokes prior grant', async () => {
    const { slug, rawToken, grantId } = await createAndIssue(agent)

    await agent.post(`/api/workflows/assignments/${slug}/remind`).expect(200)

    const stillActive = await AppDataSource.getRepository(WorkflowAccessGrant).findOne({
      where: { id: grantId },
    })
    expect(stillActive?.revokedAt).toBeNull()

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    await agent
      .post(`/api/workflows/assignments/${slug}/grants`)
      .send({ reissue: true, sendEmail: false })
      .expect(201)

    const oldGrant = await AppDataSource.getRepository(WorkflowAccessGrant).findOne({
      where: { id: grantId },
    })
    expect(oldGrant?.revokedAt).not.toBeNull()

    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(400)
  })

  it('enforces prerequisite ordering on submit', async () => {
    const createRes = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Prereq Recipient',
        recipientEmail: 'prereq@example.com',
        verificationPolicy: 'none',
        items: [{ definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting }],
      })
      .expect(201)

    const slug = createRes.body.slug as string
    const firstItemId = createRes.body.items[0].id as number

    const addRes = await agent
      .post(`/api/workflows/assignments/${slug}/items`)
      .send({
        definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting,
        prerequisiteItemId: firstItemId,
      })
      .expect(201)

    const secondItemId = addRes.body.items.find((i: { id: number }) => i.id !== firstItemId)!.id

    const grantRes = await agent
      .post(`/api/workflows/assignments/${slug}/grants`)
      .send({ sendEmail: false })
      .expect(201)
    const rawToken = new URL(grantRes.body.devLinkUrl as string).searchParams.get('t')!

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const blocked = await guestAgent.post(`/guest/items/${secondItemId}/submit`).expect(409)
    expect(blocked.body.title).toBe('Prerequisite incomplete')

    await guestAgent.post(`/guest/items/${firstItemId}/submit`).expect(200)
    await guestAgent.post(`/guest/items/${secondItemId}/submit`).expect(200)
  })

  it('does not auto-complete all-optional packets', async () => {
    const createRes = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Optional Recipient',
        recipientEmail: 'optional@example.com',
        verificationPolicy: 'none',
        items: [{ definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.consulting, isRequired: false }],
      })
      .expect(201)

    const slug = createRes.body.slug as string
    const itemId = createRes.body.items[0].id as number

    const grantRes = await agent
      .post(`/api/workflows/assignments/${slug}/grants`)
      .send({ sendEmail: false })
      .expect(201)
    const rawToken = new URL(grantRes.body.devLinkUrl as string).searchParams.get('t')!

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)
    const submit = await guestAgent.post(`/guest/items/${itemId}/submit`).expect(200)
    expect(submit.body.packetComplete).toBe(false)

    await agent.post(`/api/workflows/assignments/${slug}/complete`).expect(200)
    const detail = await agent.get(`/api/workflows/assignments/${slug}`).expect(200)
    expect(detail.body.status).toBe('completed')
  })
})
