import { createRequire } from 'node:module'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'

const requireFromApi = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const cookieParser = requireFromApi('cookie-parser')
const express = requireFromApi('express')
const session = requireFromApi('express-session')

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

import { PLATFORM_ORG_TYPE_CODE, generateSlug, roleKeysForUser } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { User } from '../../../apps/api/src/entities/User'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../../apps/api/src/entities/WorkflowResponse'
import { createAuditContextMiddleware } from '../../../apps/api/src/middleware/auditContext'
import { createOrgContextMiddleware } from '../../../apps/api/src/middleware/orgContext'
import { createGuestRouter } from '../../../apps/api/src/routes/guest'
import { createQuestionnairesRouter } from '../../../apps/api/src/routes/questionnaires'
import { createWorkflowsRouter } from '../../../apps/api/src/routes/workflows'
import { createTypeOrmSessionStore } from '../../../apps/api/src/session/typeOrmSessionStore'
import { getGuestSessionCookieName } from '../../../apps/api/src/config/env'
import { sessionCookieConfig } from '../../../apps/api/src/app'
import type { Principal } from '../../../apps/api/src/types/principal'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { describeDb } from '../setup'

const section = { id: 'main', title: 'Main', order: 0 }
const likert = {
  id: 'likert',
  min: 1,
  max: 7,
  step: 1,
  pointLabels: {
    '1': 'Point 1',
    '2': 'Point 2',
    '3': 'Point 3',
    '4': 'Point 4',
    '5': 'Point 5',
    '6': 'Point 6',
    '7': 'Point 7',
  },
}

function doc(questions: unknown[], scoring?: unknown) {
  return {
    schemaVersion: 1,
    sections: [section],
    questions,
    scaleDefinitions: [likert],
    scoring,
  }
}

const conditions = {
  id: 'conditions',
  type: 'row_grid',
  prompt: 'Conditions',
  required: true,
  sectionId: 'main',
  order: 0,
  rows: [{ id: 'other', prompt: 'Other' }],
  columns: [
    {
      id: 'had',
      type: 'single_select',
      prompt: 'Had it',
      required: true,
      options: [
        { code: 'yes', label: 'Yes' },
        { code: 'no', label: 'No' },
      ],
    },
    {
      id: 'details',
      type: 'free_text',
      prompt: 'Details',
      required: true,
      multiline: false,
      showIf: { operator: 'equals', path: 'conditions.had', value: 'yes' },
    },
    {
      id: 'meds',
      type: 'free_text',
      prompt: 'Medications',
      required: false,
      multiline: false,
      showIf: { operator: 'equals', path: 'conditions.had', value: 'yes' },
    },
  ],
}

const hiddenRows = [
  {
    id: 'gate',
    type: 'boolean',
    prompt: 'Show',
    required: true,
    sectionId: 'main',
    order: 0,
  },
  {
    id: 'symptoms',
    type: 'scale_grid',
    prompt: 'Symptoms',
    required: true,
    sectionId: 'main',
    order: 1,
    rows: [
      {
        id: 'a',
        prompt: 'A',
        required: true,
        scaleDefinitionId: 'likert',
        showIf: { operator: 'equals', path: 'gate', value: true },
      },
      {
        id: 'b',
        prompt: 'B',
        required: true,
        scaleDefinitionId: 'likert',
        showIf: { operator: 'equals', path: 'symptoms.a', value: 7 },
      },
    ],
  },
]

const skipGrid = {
  id: 'mood',
  type: 'scale_grid',
  prompt: 'Mood',
  required: true,
  sectionId: 'main',
  order: 0,
  skip: { enabled: true, prompt: 'Skip this grid' },
  rows: [{ id: 'low', prompt: 'Low', required: true, scaleDefinitionId: 'likert' }],
}

let nextClaimOctet = 80

function nextIp(): string {
  nextClaimOctet += 1
  return `203.0.113.${nextClaimOctet}`
}

function operatorPrincipal(userId: number, orgId: number, orgSlug: string): Principal {
  return testPrincipal({
    userId,
    orgId,
    orgSlug,
    isAdmin: true,
    isProvider: false,
    roleKeys: roleKeysForUser(PLATFORM_ORG_TYPE_CODE, false, true, false),
    orgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    canAccessPhi: true,
  })
}

function makeTestApp(getPrincipal: () => Principal | undefined) {
  const app = express()
  app.set('trust proxy', 1)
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
    const principal = getPrincipal()
    if (principal != null) req.principal = principal
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/questionnaires', createQuestionnairesRouter(AppDataSource))
  app.use('/api/workflows', createWorkflowsRouter(AppDataSource))
  app.use('/guest', guestSession, createGuestRouter(AppDataSource))
  return app
}

describeDb('questionnaire rating grids', () => {
  let org: Org
  let user: User
  let principal: Principal
  let agent: ReturnType<typeof request.agent>

  beforeEach(() => {
    vi.stubEnv('QUIVER_ENV', 'test')
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  beforeAll(async () => {
    org = new Org()
    org.name = `Platform Test ${generateSlug()}`
    org.type = PLATFORM_ORG_TYPE_CODE
    org.isHipaaCe = false
    org.deactivatedAt = null
    org = await AppDataSource.getRepository(Org).save(org)
    user = new User()
    user.email = `q-grids-${generateSlug()}@ex.com`
    user.firstName = 'Q'
    user.lastName = 'Grids'
    user.orgId = org.id
    user.isAdmin = true
    user.isProvider = false
    user.cognitoSub = null
    user.deactivatedAt = null
    user = await AppDataSource.getRepository(User).save(user)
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

  async function publish(schema: unknown): Promise<{ slug: string; version: number }> {
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Grids', schema })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    return { slug, version: draft.body.version as number }
  }

  function post(slug: string, version: number, answers: Record<string, unknown>) {
    return agent.post(`/api/questionnaires/${slug}/${version}/test-response`).send({ answers })
  }

  async function claim(
    slug: string,
  ): Promise<{ guest: ReturnType<typeof request.agent>; itemId: number }> {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextIp())
      .send({ token: createRes.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    return { guest, itemId: packet.body.items[0].id as number }
  }

  async function stored(responseId: number): Promise<Record<string, unknown>> {
    const row = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: responseId,
    })
    return row.answers
  }

  async function guestRow(itemId: number): Promise<WorkflowResponse> {
    return AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
  }

  it('testResponseDropsHiddenColumn', async () => {
    const { slug, version } = await publish(doc([conditions]))
    const res = await post(slug, version, {
      'conditions.other.had': 'no',
      'conditions.other.details': 'secret text',
      'conditions.other.meds': 'aspirin',
    }).expect(201)
    const answers = await stored(res.body.responseId as number)
    expect(answers['conditions.other.had']).toBe('no')
    expect(answers['conditions.other.details']).toBeUndefined()
    expect(answers['conditions.other.meds']).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain('secret text')
  })

  it('guestSubmitDropsHiddenColumn', async () => {
    const { slug } = await publish(doc([conditions]))
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({
        answers: {
          'conditions.other.had': 'no',
          'conditions.other.details': 'secret text',
          'conditions.other.meds': 'aspirin',
        },
      })
      .expect(200)
    const row = await guestRow(itemId)
    expect(row.answers['conditions.other.details']).toBeUndefined()
    expect(row.answers['conditions.other.meds']).toBeUndefined()
    expect(row.status).toBe('submitted')
    expect(JSON.stringify(res.body)).not.toContain('secret text')
  })

  it('testResponseRequiresVisibleColumn', async () => {
    const { slug, version } = await publish(doc([conditions]))
    const res = await post(slug, version, { 'conditions.other.had': 'yes' }).expect(422)
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        { questionId: 'conditions.other.details', message: 'This question is required' },
      ]),
    )
  })

  it('guestSubmitRequiresVisibleColumn', async () => {
    const { slug } = await publish(doc([conditions]))
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'conditions.other.had': 'yes' } })
      .expect(422)
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        { questionId: 'conditions.other.details', message: 'This question is required' },
      ]),
    )
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
  })

  it('testResponseOmitsARowThatDependsOnAHiddenRow', async () => {
    const { slug, version } = await publish(
      doc(hiddenRows, [
        { kind: 'declarative', name: 'total', terms: [{ path: 'symptoms.b', weight: 1 }] },
      ]),
    )
    const res = await post(slug, version, { gate: false, 'symptoms.a': 7, 'symptoms.b': 7 }).expect(
      201,
    )
    const answers = await stored(res.body.responseId as number)
    expect(answers['symptoms.b']).toBeUndefined()
    expect(res.body.scores[0].value).toBe(0)
  })

  it('guestSubmitOmitsARowThatDependsOnAHiddenRow', async () => {
    const { slug } = await publish(
      doc(hiddenRows, [
        { kind: 'declarative', name: 'total', terms: [{ path: 'symptoms.b', weight: 1 }] },
      ]),
    )
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { gate: false, 'symptoms.a': 7, 'symptoms.b': 7 } })
      .expect(200)
    const row = await guestRow(itemId)
    expect(row.answers['symptoms.b']).toBeUndefined()
    expect(res.body.scores[0].value).toBe(0)
  })

  it('testResponseSkipDropsRequiredRows', async () => {
    const { slug, version } = await publish(doc([skipGrid]))
    const res = await post(slug, version, { 'mood.skip': true }).expect(201)
    expect(await stored(res.body.responseId as number)).toEqual({ 'mood.skip': true })
  })

  it('guestSubmitSkipDropsRequiredRows', async () => {
    const { slug } = await publish(doc([skipGrid]))
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'mood.skip': true } })
      .expect(200)
    const row = await guestRow(itemId)
    expect(row.answers).toEqual({ 'mood.skip': true })
    expect(row.status).toBe('submitted')
  })
})
