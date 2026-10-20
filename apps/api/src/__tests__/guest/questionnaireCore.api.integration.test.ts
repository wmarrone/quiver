import cookieParser from 'cookie-parser'
import express from 'express'
import session from 'express-session'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import {
  PLATFORM_ORG_TYPE_CODE,
  TEST_ALL_TYPES_QUESTIONNAIRE_SLUG,
  generateSlug,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../entities/WorkflowDefinition'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { AuditLog } from '../../entities/AuditLog'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createGuestRouter } from '../../routes/guest'
import { createQuestionnairesRouter } from '../../routes/questionnaires'
import { createWorkflowsRouter } from '../../routes/workflows'
import { createTypeOrmSessionStore } from '../../session/typeOrmSessionStore'
import {
  getGuestApexBaseUrl,
  getGuestCareBaseUrl,
  getGuestSessionCookieName,
} from '../../config/env'
import { WORKFLOW_AUDIT_ACTIONS } from '../../audit/workflowAuditActions'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import { sessionCookieConfig } from '../../app'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const run = process.env.QUIVER_INTEGRATION_DB === '1'
const describeOrSkip = run ? describe : describe.skip

const validAnswers = {
  preferred_contact: 'email',
  interests: ['hearing'],
  years_experience: 5,
  satisfaction: 4,
  start_date: '2024-06-01',
  newsletter: true,
}

const minimalDraftSchema = {
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  questions: [
    {
      id: 'q1',
      type: 'boolean',
      prompt: 'Yes?',
      required: true,
      sectionId: 'main',
      order: 0,
    },
  ],
} as const

async function createDraftQuestionnaire(
  agent: ReturnType<typeof request.agent>,
  slug?: string,
): Promise<{ slug: string; version: number }> {
  const draftSlug = slug ?? generateSlug()
  const draftRes = await agent
    .post('/api/questionnaires')
    .send({
      slug: draftSlug,
      title: 'Draft QA test',
      schema: minimalDraftSchema,
    })
    .expect(201)
  return { slug: draftSlug, version: draftRes.body.version as number }
}

function operatorPrincipal(userId: number, orgId: number, orgSlug: string): Principal {
  return testPrincipal({
    userId,
    orgId,
    orgSlug,
    isAdmin: true,
    isProvider: false,
    roleKeys: roleKeysForUser(PLATFORM_ORG_TYPE_CODE, true, false),
    orgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    canAccessPhi: true,
  })
}

async function makePlatformOrg(): Promise<Org> {
  const o = new Org()
  o.name = `Platform Test ${generateSlug()}`
  o.type = PLATFORM_ORG_TYPE_CODE
  o.isHipaaCe = false
  o.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(o)
}

async function makeUser(orgId: number): Promise<User> {
  const u = new User()
  u.email = `q-test-${generateSlug()}@ex.com`
  u.firstName = 'Q'
  u.lastName = 'T'
  u.orgId = orgId
  u.isAdmin = true
  u.isProvider = false
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

let nextClaimOctet = 1

function nextClaimForwardedFor(): string {
  nextClaimOctet += 1
  return `203.0.113.${nextClaimOctet}`
}

async function claimGuestItem(
  staff: ReturnType<typeof request.agent>,
  definitionSlug: string,
): Promise<{ guest: ReturnType<typeof request.agent>; itemId: number }> {
  const createRes = await staff
    .post('/api/questionnaires/test-assignment')
    .send({ definitionSlug })
    .expect(201)
  // Claim allows 10 attempts per client IP per minute. This file already uses
  // that budget on the loopback address, so each helper claim has its own.
  const guest = request.agent(makeTestApp(() => undefined, { trustProxy: true }))
  await guest
    .post('/guest/claim')
    .set('X-Forwarded-For', nextClaimForwardedFor())
    .send({ token: createRes.body.grantToken })
    .expect(200)
  const packet = await guest.get('/guest/packet').expect(200)
  const itemId = packet.body.items[0].id as number
  return { guest, itemId }
}

async function claimOptionalGuestItem(
  staff: ReturnType<typeof request.agent>,
  definitionSlug: string,
): Promise<{ guest: ReturnType<typeof request.agent>; itemId: number }> {
  const createRes = await staff
    .post('/api/workflows/assignments')
    .send({
      recipientName: 'Test Recipient',
      recipientEmail: 'recipient@example.com',
      verificationPolicy: 'none',
      items: [{ definitionSlug, isRequired: false }],
    })
    .expect(201)
  const slug = createRes.body.slug as string
  const itemId = (createRes.body.items as Array<{ id: number }>)[0]?.id
  const grantRes = await staff
    .post(`/api/workflows/assignments/${slug}/grants`)
    .send({ sendEmail: false })
    .expect(201)
  const token = new URL(grantRes.body.devLinkUrl as string).searchParams.get('t')
  const guest = request.agent(makeTestApp(() => undefined, { trustProxy: true }))
  await guest
    .post('/guest/claim')
    .set('X-Forwarded-For', nextClaimForwardedFor())
    .send({ token })
    .expect(200)
  return { guest, itemId: itemId as number }
}

async function itemWriteSnapshot(itemId: number): Promise<{
  answers: Record<string, unknown> | null
  responseStatus: string | null
  itemStatus: string | null
  updatedAt: string | null
}> {
  const row = await AppDataSource.getRepository(WorkflowResponse).findOne({
    where: { workflowAssignmentItemId: itemId },
  })
  const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOne({
    where: { id: itemId },
  })
  return {
    answers: row?.answers ?? null,
    responseStatus: row?.status ?? null,
    itemStatus: item?.status ?? null,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  }
}

async function submitAuditCount(itemId: number): Promise<number> {
  return AppDataSource.getRepository(AuditLog).count({
    where: { action: WORKFLOW_AUDIT_ACTIONS.ITEM_SUBMITTED, resourceId: itemId },
  })
}

function makeTestApp(
  getPrincipal: () => Principal | undefined,
  options?: { trustProxy?: boolean },
) {
  const app = express()
  if (options?.trustProxy === true) app.set('trust proxy', 1)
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
    if (p != null) req.principal = p
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/questionnaires', createQuestionnairesRouter(AppDataSource))
  app.use('/api/workflows', createWorkflowsRouter(AppDataSource))
  app.use('/guest', guestSession, createGuestRouter(AppDataSource))
  return app
}

describeOrSkip('questionnaire core (FEAT-26)', () => {
  let org: Org
  let user: User
  let principal: Principal
  let agent: ReturnType<typeof request.agent>

  beforeEach(() => {
    // Guest grant tokens are returned only when QUIVER_ENV is dev or test.
    // The session cookie defaults to Secure. Supertest speaks plain HTTP.
    vi.stubEnv('QUIVER_ENV', 'test')
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    org = await makePlatformOrg()
    user = await makeUser(org.id)
    await AppDataSource.getRepository(OrgFeatureGrant).save(
      AppDataSource.getRepository(OrgFeatureGrant).create({
        orgId: org.id,
        roleKey: 'platform_admin',
        featureKey: 'guest-workflow-access',
        enabled: true,
      }),
    )
    principal = operatorPrincipal(user.id, org.id, org.slug)
    agent = request.agent(makeTestApp(() => principal))
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('lists test-all-types questionnaire in catalog', async () => {
    const res = await agent.get('/api/questionnaires').expect(200)
    const items = res.body.items as Array<{ slug: string; version: number; status: string }>
    expect(items.some((i) => i.slug === TEST_ALL_TYPES_QUESTIONNAIRE_SLUG && i.version === 1)).toBe(
      true,
    )
  })

  it('submits test response with validation and scoring', async () => {
    const res = await agent
      .post(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/1/test-response`)
      .send({ answers: validAnswers })
      .expect(201)

    expect(res.body.scores).toBeDefined()
    expect(res.body.scores.length).toBeGreaterThan(0)
    expect(res.body.responseId).toBeGreaterThan(0)

    const row = await AppDataSource.getRepository(WorkflowResponse).findOne({
      where: { id: res.body.responseId as number },
    })
    expect(row?.isTest).toBe(true)
    expect(row?.scores).not.toBeNull()
  })

  it('segregates test responses from default listing', async () => {
    const withoutTest = await agent
      .get(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/responses?orgSlug=${org.slug}`)
      .expect(200)
    const withTest = await agent
      .get(
        `/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/responses?includeTest=true&orgSlug=${org.slug}`,
      )
      .expect(200)
    expect(withTest.body.items.length).toBeGreaterThanOrEqual(withoutTest.body.items.length)
  })

  it('guest test assignment validates and scores on submit', async () => {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: TEST_ALL_TYPES_QUESTIONNAIRE_SLUG })
      .expect(201)

    const rawToken = createRes.body.grantToken as string

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const packet = await guestAgent.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number

    const item = await guestAgent.get(`/guest/items/${itemId}`).expect(200)
    expect(item.body.definition.slug).toBe(TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    expect(item.body.definition.schema.schemaVersion).toBe(1)

    await guestAgent
      .put(`/guest/items/${itemId}/response`)
      .send({ answers: validAnswers })
      .expect(200)

    await guestAgent.post(`/guest/items/${itemId}/submit`).expect(200)

    const responseRow = await AppDataSource.getRepository(WorkflowResponse).findOne({
      where: { workflowAssignmentItemId: itemId },
    })
    expect(responseRow?.isTest).toBe(true)
    expect(responseRow?.status).toBe('submitted')
    expect(responseRow?.scores?.length).toBeGreaterThan(0)
  })

  it('keeps the live session able to read the completed packet read-only', async () => {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: TEST_ALL_TYPES_QUESTIONNAIRE_SLUG })
      .expect(201)

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: createRes.body.grantToken }).expect(200)
    const itemId = (await guestAgent.get('/guest/packet').expect(200)).body.items[0].id as number

    await guestAgent
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: validAnswers })
      .expect(200)

    // Grant is revoked on completion, but the already-authenticated session may
    // still GET the completed packet so the recipient sees a confirmation.
    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.status).toBe('completed')
    expect(packet.body.completedAt).not.toBeNull()
    expect(packet.body.items[0].status).toBe('submitted')

    // Reading an item is allowed; writing is not.
    await guestAgent.get(`/guest/items/${itemId}`).expect(200)
    await guestAgent
      .put(`/guest/items/${itemId}/response`)
      .send({ answers: validAnswers })
      .expect(401)
  })

  it('rejects invalid submit with validation errors', async () => {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: TEST_ALL_TYPES_QUESTIONNAIRE_SLUG })
      .expect(201)

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: createRes.body.grantToken }).expect(200)
    const itemId = (await guestAgent.get('/guest/packet').expect(200)).body.items[0].id as number

    await guestAgent.put(`/guest/items/${itemId}/response`).send({ answers: {} }).expect(200)
    const submit = await guestAgent.post(`/guest/items/${itemId}/submit`).expect(422)
    expect(submit.body.type).toBe('/problems/validation-failed')
  })

  it('submits atomically with answers in submit body (no prior save)', async () => {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: TEST_ALL_TYPES_QUESTIONNAIRE_SLUG })
      .expect(201)

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: createRes.body.grantToken }).expect(200)
    const itemId = (await guestAgent.get('/guest/packet').expect(200)).body.items[0].id as number

    await guestAgent
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: validAnswers })
      .expect(200)

    const responseRow = await AppDataSource.getRepository(WorkflowResponse).findOne({
      where: { workflowAssignmentItemId: itemId },
    })
    expect(responseRow?.status).toBe('submitted')
    expect(responseRow?.scores?.length).toBeGreaterThan(0)
  })

  it('routes guest test link to Care when surface=care', async () => {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: TEST_ALL_TYPES_QUESTIONNAIRE_SLUG, surface: 'care' })
      .expect(201)

    expect(createRes.body.devLinkUrl).toContain(getGuestCareBaseUrl())
    expect(createRes.body.devLinkUrl).not.toContain(getGuestApexBaseUrl())
  })

  it('routes guest test link to Apex by default', async () => {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: TEST_ALL_TYPES_QUESTIONNAIRE_SLUG })
      .expect(201)

    expect(createRes.body.devLinkUrl).toContain(getGuestApexBaseUrl())
  })

  it('keeps retired questionnaire version readable in catalog', async () => {
    const slug = generateSlug()
    const draftRes = await agent
      .post('/api/questionnaires')
      .send({
        slug,
        title: 'Retire test',
        schema: {
          schemaVersion: 1,
          sections: [{ id: 'main', title: 'Main', order: 0 }],
          questions: [
            {
              id: 'q1',
              type: 'boolean',
              prompt: 'Yes?',
              required: true,
              sectionId: 'main',
              order: 0,
            },
          ],
        },
      })
      .expect(201)

    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draftRes.body.version })
      .expect(200)
    await agent.post(`/api/questionnaires/${slug}/${draftRes.body.version}/deprecate`).expect(200)

    const getRes = await agent
      .get(`/api/questionnaires/${slug}/${draftRes.body.version}`)
      .expect(200)
    expect(getRes.body.status).toBe('retired')

    const def = await AppDataSource.getRepository(WorkflowDefinition).findOne({
      where: { slug, version: draftRes.body.version },
    })
    expect(def?.deactivatedAt).toBeNull()
  })

  it('writes audit events for response read and list', async () => {
    const submitRes = await agent
      .post(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/1/test-response`)
      .send({ answers: validAnswers })
      .expect(201)

    const responseId = submitRes.body.responseId as number
    await agent.get(`/api/questionnaires/responses/${responseId}?orgSlug=${org.slug}`).expect(200)
    await agent
      .get(
        `/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/responses?includeTest=true&orgSlug=${org.slug}`,
      )
      .expect(200)

    const auditRepo = AppDataSource.getRepository(AuditLog)
    const readEvents = await auditRepo.find({
      where: { action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_READ },
      order: { id: 'DESC' },
      take: 5,
    })
    const listEvents = await auditRepo.find({
      where: { action: WORKFLOW_AUDIT_ACTIONS.RESPONSES_LISTED },
      order: { id: 'DESC' },
      take: 5,
    })
    expect(readEvents.some((e) => e.resourceId === responseId)).toBe(true)
    expect(listEvents.length).toBeGreaterThan(0)
  })

  it('submits test response for a draft questionnaire', async () => {
    const { slug, version } = await createDraftQuestionnaire(agent)
    const res = await agent
      .post(`/api/questionnaires/${slug}/${version}/test-response`)
      .send({ answers: { q1: true } })
      .expect(201)

    expect(res.body.responseId).toBeGreaterThan(0)
    const row = await AppDataSource.getRepository(WorkflowResponse).findOne({
      where: { id: res.body.responseId as number },
    })
    expect(row?.isTest).toBe(true)
    expect(row?.status).toBe('submitted')
  })

  it('creates guest test assignment for a draft questionnaire', async () => {
    const { slug } = await createDraftQuestionnaire(agent)
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)

    expect(createRes.body.grantToken).toBeTruthy()
    expect(createRes.body.devLinkUrl).toBeTruthy()

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: createRes.body.grantToken }).expect(200)
    const itemId = (await guestAgent.get('/guest/packet').expect(200)).body.items[0].id as number

    await guestAgent
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { q1: true } })
      .expect(200)

    const responseRow = await AppDataSource.getRepository(WorkflowResponse).findOne({
      where: { workflowAssignmentItemId: itemId },
    })
    expect(responseRow?.isTest).toBe(true)
    expect(responseRow?.status).toBe('submitted')
  })

  it('guest test assignment skips PHI verification gate', async () => {
    const slug = generateSlug()
    await agent
      .post('/api/questionnaires')
      .send({
        slug,
        title: 'PHI draft test',
        isPhi: true,
        schema: minimalDraftSchema,
      })
      .expect(201)

    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)

    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: createRes.body.grantToken }).expect(200)

    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.verified).toBe(true)
    expect(packet.body.items[0].gated).toBe(false)

    const itemId = packet.body.items[0].id as number
    await guestAgent.get(`/guest/items/${itemId}`).expect(200)
  })

  it('omits grantToken from test-assignment when not in dev or test', async () => {
    vi.stubEnv('QUIVER_ENV', 'production')
    const { slug } = await createDraftQuestionnaire(agent)
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    expect(createRes.body.grantToken).toBeUndefined()
    expect(createRes.body.devLinkUrl).toBeUndefined()
    expect(createRes.body.assignmentSlug).toBeTruthy()
  })

  it('no-body submit to another assignment in the same org is not found', async () => {
    const victim = await claimGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    const attacker = await claimGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    await victim.guest
      .put(`/guest/items/${victim.itemId}/response`)
      .send({ answers: validAnswers })
      .expect(200)
    const before = await itemWriteSnapshot(victim.itemId)
    const res = await attacker.guest.post(`/guest/items/${victim.itemId}/submit`).expect(404)
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(res.body.type).toBe(PROBLEM_TYPES.notFound)
    expect(res.body.answers).toBeUndefined()
    expect(await itemWriteSnapshot(victim.itemId)).toEqual(before)
    expect(await submitAuditCount(victim.itemId)).toBe(0)
  })

  it('no-body submit to an item in another org is not found', async () => {
    const otherOrg = await makePlatformOrg()
    const otherUser = await makeUser(otherOrg.id)
    await AppDataSource.getRepository(OrgFeatureGrant).save(
      AppDataSource.getRepository(OrgFeatureGrant).create({
        orgId: otherOrg.id,
        roleKey: 'platform_admin',
        featureKey: 'guest-workflow-access',
        enabled: true,
      }),
    )
    const otherAgent = request.agent(
      makeTestApp(() => operatorPrincipal(otherUser.id, otherOrg.id, otherOrg.slug)),
    )
    const victim = await claimGuestItem(otherAgent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    const attacker = await claimGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    await victim.guest
      .put(`/guest/items/${victim.itemId}/response`)
      .send({ answers: validAnswers })
      .expect(200)
    const before = await itemWriteSnapshot(victim.itemId)
    const res = await attacker.guest.post(`/guest/items/${victim.itemId}/submit`).expect(404)
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(res.body.type).toBe(PROBLEM_TYPES.notFound)
    expect(res.body.answers).toBeUndefined()
    expect(await itemWriteSnapshot(victim.itemId)).toEqual(before)
    expect(await submitAuditCount(victim.itemId)).toBe(0)
  })

  it('no-body submit of an already submitted item does not rewrite it', async () => {
    // A required single item completes the packet and expires the grant, so the
    // next write is 401 before submitItem. An optional item stays open and the
    // second submit reaches the already-submitted rejection.
    const { guest, itemId } = await claimOptionalGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    await guest.put(`/guest/items/${itemId}/response`).send({ answers: validAnswers }).expect(200)
    await guest.post(`/guest/items/${itemId}/submit`).expect(200)
    const before = await itemWriteSnapshot(itemId)
    const again = await guest.post(`/guest/items/${itemId}/submit`).expect(409)
    expect(again.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(again.body.type).toBe(PROBLEM_TYPES.conflict)
    expect(again.body.title).toBe('Item already submitted')
    expect(await itemWriteSnapshot(itemId)).toEqual(before)
    expect(await submitAuditCount(itemId)).toBe(1)
  })

  it('no-body resubmit of a required item is unauthorized', async () => {
    const { guest, itemId } = await claimGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    await guest.put(`/guest/items/${itemId}/response`).send({ answers: validAnswers }).expect(200)
    await guest.post(`/guest/items/${itemId}/submit`).expect(200)
    const before = await itemWriteSnapshot(itemId)
    expect(before.responseStatus).toBe('submitted')
    const again = await guest.post(`/guest/items/${itemId}/submit`).expect(401)
    expect(again.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(again.body.type).toBe(PROBLEM_TYPES.authRequired)
    expect(again.body.answers).toBeUndefined()
    expect(await itemWriteSnapshot(itemId)).toEqual(before)
    expect(await submitAuditCount(itemId)).toBe(1)
  })

  it('no-body submit with no saved draft matches an empty object body', async () => {
    const bare = await claimGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    const empty = await claimGuestItem(agent, TEST_ALL_TYPES_QUESTIONNAIRE_SLUG)
    const noBody = await bare.guest.post(`/guest/items/${bare.itemId}/submit`)
    const emptyBody = await empty.guest.post(`/guest/items/${empty.itemId}/submit`).send({})
    expect(noBody.status).toBe(422)
    expect(noBody.body.type).toBe(PROBLEM_TYPES.validationFailed)
    expect(noBody.status).toBe(emptyBody.status)
    expect(noBody.body).toEqual(emptyBody.body)
  })

  it('rejects real workflow assignment with a draft definition', async () => {
    const { slug, version } = await createDraftQuestionnaire(agent)
    await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Test Recipient',
        items: [{ definitionSlug: slug, definitionVersion: version }],
      })
      .expect(400)
  })

  it('phiFlaggedDrillDownResponseIsDeniedWithoutPhiAccess', async () => {
    const slug = generateSlug()
    const draftRes = await agent
      .post('/api/questionnaires')
      .send({
        slug,
        title: 'PHI gate synthetic',
        isPhi: true,
        schema: minimalDraftSchema,
      })
      .expect(201)
    const version = draftRes.body.version as number
    const submitRes = await agent
      .post(`/api/questionnaires/${slug}/${version}/test-response`)
      .send({ answers: { q1: false } })
      .expect(201)
    const responseId = submitRes.body.responseId as number

    const nonPhi = await agent
      .post(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/1/test-response`)
      .send({ answers: validAnswers })
      .expect(201)
    const nonPhiId = nonPhi.body.responseId as number

    principal.canAccessPhi = false
    try {
      const denied = await agent
        .get(`/api/questionnaires/responses/${responseId}?orgSlug=${org.slug}`)
        .expect(403)
      expect(denied.body.type).toBe(PROBLEM_TYPES.phiRestrictedContext)
      expect(denied.body.answers).toBeUndefined()
      expect(denied.body.scores).toBeUndefined()

      const readEvents = await AppDataSource.getRepository(AuditLog).find({
        where: {
          action: WORKFLOW_AUDIT_ACTIONS.RESPONSE_READ,
          resourceId: responseId,
        },
      })
      expect(readEvents).toHaveLength(0)

      const allowed = await agent
        .get(`/api/questionnaires/responses/${nonPhiId}?orgSlug=${org.slug}`)
        .expect(200)
      expect(allowed.body.answers).toBeDefined()
      expect(allowed.body.scores).toBeDefined()
    } finally {
      principal.canAccessPhi = true
    }
  })

  it('requires orgSlug on questionnaire response list and detail', async () => {
    await agent
      .get(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/responses`)
      .expect(400)
    const submitRes = await agent
      .post(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/1/test-response`)
      .send({ answers: validAnswers })
      .expect(201)
    await agent.get(`/api/questionnaires/responses/${submitRes.body.responseId}`).expect(400)
    await agent
      .get(`/api/questionnaires/responses/${submitRes.body.responseId}?orgSlug=no-such-org`)
      .expect(404)
  })

  it('scopes test response delete to the requested org', async () => {
    const submitRes = await agent
      .post(`/api/questionnaires/${TEST_ALL_TYPES_QUESTIONNAIRE_SLUG}/1/test-response`)
      .send({ answers: validAnswers })
      .expect(201)
    const responseId = submitRes.body.responseId as number

    await agent.delete(`/api/questionnaires/responses/${responseId}`).expect(400)

    const otherOrg = await makePlatformOrg()
    await agent
      .delete(`/api/questionnaires/responses/${responseId}?orgSlug=${otherOrg.slug}`)
      .expect(404)

    await agent
      .delete(`/api/questionnaires/responses/${responseId}?orgSlug=${org.slug}`)
      .expect(204)

    await agent.get(`/api/questionnaires/responses/${responseId}?orgSlug=${org.slug}`).expect(404)
  })
})
