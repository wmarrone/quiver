import cookieParser from 'cookie-parser'
import express from 'express'
import session from 'express-session'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'
import { STUB_WORKFLOW_DEFINITION_SLUGS } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuditLog } from '../../entities/AuditLog'
import { Org } from '../../entities/Org'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'
import { User } from '../../entities/User'
import { WorkflowAccessGrant } from '../../entities/WorkflowAccessGrant'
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
    roleKeys: roleKeysForUser(orgType, true, false),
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
  const row = AppDataSource.getRepository(OrgFeatureOverride).create({
    orgId,
    roleKey: '*',
    featureKey: 'guest-workflow-access',
    enabled: true,
  })
  await AppDataSource.getRepository(OrgFeatureOverride).save(row)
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
    items?: Array<{ definitionSlug: string; isRequired?: boolean }>
  } = {},
): Promise<{ slug: string; rawToken: string; grantId: number; itemIds: number[] }> {
  const createRes = await agent
    .post('/api/workflows/assignments')
    .send({
      recipientName: 'Test Recipient',
      recipientEmail: 'recipient@example.com',
      verificationPolicy: opts.verificationPolicy ?? 'none',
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

    await guestAgent
      .put(`/guest/items/${itemId}/response`)
      .send({ answers: { q1: 'answer' } })
      .expect(200)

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
    const { rawToken, itemIds } = await createAndIssue(agent, {
      verificationPolicy: 'knowledge_and_otp',
      definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.intake,
    })
    const itemId = itemIds[0]!
    const guestAgent = request.agent(makeTestApp(() => undefined))
    await guestAgent.post('/guest/claim').send({ token: rawToken }).expect(200)

    const blocked = await guestAgent.get(`/guest/items/${itemId}`).expect(403)
    expect(blocked.body.type).toBe('/problems/guest-verification-required')

    const packet = await guestAgent.get('/guest/packet').expect(200)
    expect(packet.body.items[0].gated).toBe(true)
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
