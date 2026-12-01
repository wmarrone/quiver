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

import {
  FREE_TEXT_DEFAULT_MAX,
  PLATFORM_ORG_TYPE_CODE,
  generateSlug,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { User } from '../../../apps/api/src/entities/User'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../../apps/api/src/entities/WorkflowResponse'
import { WORKFLOW_AUDIT_ACTIONS } from '../../../apps/api/src/audit/workflowAuditActions'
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
import { createLoggedInPlatformAdminClient } from '../helpers/platformAdminClient'
import { describeDb } from '../setup'

const SENTINEL = 'made-up-detail-sentence'
const section = { id: 'main', title: 'Main', order: 0 }

function doc(questions: unknown[], scoring?: unknown) {
  return { schemaVersion: 1, sections: [section], questions, scoring }
}

const ear = {
  id: 'ear_surgery',
  type: 'composite',
  prompt: 'History',
  required: true,
  sectionId: 'main',
  order: 0,
  subFields: [
    {
      id: 'had',
      type: 'boolean',
      prompt: 'Ear surgery',
      required: true,
      trueLabel: 'Yes',
      falseLabel: 'No',
    },
    {
      id: 'details',
      type: 'free_text',
      prompt: 'Details',
      required: true,
      multiline: false,
      showIf: { operator: 'equals', path: 'ear_surgery.had', value: true },
    },
  ],
}

const onset = {
  id: 'onset',
  type: 'composite',
  prompt: 'Onset',
  required: true,
  sectionId: 'main',
  order: 0,
  subFields: [
    {
      id: 'mode',
      type: 'single_select',
      prompt: 'Mode',
      required: true,
      options: [
        { code: 'years', label: 'Years' },
        { code: 'event', label: 'Event' },
      ],
    },
    {
      id: 'years',
      type: 'numeric',
      prompt: 'Years',
      required: true,
      showIf: { operator: 'equals', path: 'onset.mode', value: 'years' },
    },
    {
      id: 'event',
      type: 'free_text',
      prompt: 'Event',
      required: true,
      multiline: false,
      showIf: { operator: 'equals', path: 'onset.mode', value: 'event' },
    },
  ],
}

function hear(order = 0) {
  return {
    id: 'hear',
    type: 'single_select',
    prompt: 'How did you hear about us',
    required: true,
    sectionId: 'main',
    order,
    options: [
      { code: 'clinic', label: 'Clinic' },
      { code: 'other', label: 'Other', allowOther: true },
    ],
  }
}

function score(path: string, weight = 1) {
  return [{ kind: 'declarative', name: 'total', terms: [{ path, weight }] }]
}

let nextClaimOctet = 40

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

describeDb('questionnaire composite fields', () => {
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
    user.email = `q-composite-${generateSlug()}@ex.com`
    user.firstName = 'Q'
    user.lastName = 'Composite'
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
      .send({ slug, title: 'Composite', schema })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    return { slug, version: draft.body.version as number }
  }

  function post(
    slug: string,
    version: number,
    answers: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) {
    return agent
      .post(`/api/questionnaires/${slug}/${version}/test-response`)
      .send({ answers, ...extra })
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

  it('testResponseDropsHiddenSurgeryDetails', async () => {
    const { slug, version } = await publish(doc([ear]))
    const res = await post(slug, version, {
      'ear_surgery.had': false,
      'ear_surgery.details': SENTINEL,
    }).expect(201)
    const answers = await stored(res.body.responseId as number)
    expect(answers['ear_surgery.had']).toBe(false)
    expect(answers['ear_surgery.details']).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain(SENTINEL)
  })

  it('guestSubmitDropsHiddenSurgeryDetails', async () => {
    const { slug } = await publish(doc([ear]))
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': false, 'ear_surgery.details': SENTINEL } })
      .expect(200)
    const row = await guestRow(itemId)
    expect(row.answers['ear_surgery.details']).toBeUndefined()
    expect(row.status).toBe('submitted')
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).toBe('submitted')
    expect(JSON.stringify(res.body)).not.toContain(SENTINEL)
  })

  it('testResponseOnsetStoresOnlyTheSelectedBranch', async () => {
    const { slug, version } = await publish(doc([onset]))
    const years = await post(slug, version, {
      'onset.mode': 'years',
      'onset.years': 4,
      'onset.event': 'last spring',
    }).expect(201)
    const yearAnswers = await stored(years.body.responseId as number)
    expect(yearAnswers['onset.years']).toBe(4)
    expect(yearAnswers['onset.event']).toBeUndefined()
    const event = await post(slug, version, {
      'onset.mode': 'event',
      'onset.years': 4,
      'onset.event': 'last spring',
    }).expect(201)
    const eventAnswers = await stored(event.body.responseId as number)
    expect(eventAnswers['onset.event']).toBe('last spring')
    expect(eventAnswers['onset.years']).toBeUndefined()
  })

  it('guestSubmitOnsetStoresOnlyTheSelectedBranch', async () => {
    const { slug } = await publish(doc([onset]))
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'onset.mode': 'years', 'onset.years': 4, 'onset.event': 'last spring' } })
      .expect(200)
    const row = await guestRow(itemId)
    expect(row.answers['onset.years']).toBe(4)
    expect(row.answers['onset.event']).toBeUndefined()
    expect(row.status).toBe('submitted')
  })

  it('testResponseRequiresOtherText', async () => {
    const { slug, version } = await publish(doc([hear()]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await post(slug, version, {
      hear: 'other',
      'hear.other': '   ',
      stray: SENTINEL,
    }).expect(422)
    expect(res.body.errors).toEqual(
      expect.arrayContaining([{ questionId: 'hear.other', message: 'This question is required' }]),
    )
    expect(JSON.stringify(res.body)).not.toContain(SENTINEL)
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('guestSubmitRequiresOtherText', async () => {
    const { slug } = await publish(doc([hear()]))
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { hear: 'other', secret: SENTINEL } })
      .expect(422)
    const row = await guestRow(itemId)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(row.status).toBe('in_progress')
    expect(row.scores).toBeNull()
    expect(item.status).not.toBe('submitted')
    expect(JSON.stringify(res.body)).not.toContain(SENTINEL)
  })

  it('testResponseRejectsUnknownSubField', async () => {
    const { slug, version } = await publish(doc([ear]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await post(slug, version, {
      'ear_surgery.had': false,
      'ear_surgery.secret': SENTINEL,
    }).expect(422)
    expect(res.body.errors).toEqual([
      { questionId: '_unknown', message: 'Unknown answer key', count: 1 },
    ])
    const body = JSON.stringify(res.body)
    expect(body).not.toContain('ear_surgery.secret')
    expect(body).not.toContain(SENTINEL)
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('guestSubmitRejectsUnknownSubField', async () => {
    const { slug } = await publish(doc([ear]))
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': false, 'ear_surgery.secret': SENTINEL } })
      .expect(422)
    const body = JSON.stringify(res.body)
    expect(body).not.toContain('ear_surgery.secret')
    expect(body).not.toContain(SENTINEL)
    const row = await guestRow(itemId)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
    expect(row.answers['ear_surgery.secret']).toBeUndefined()
  })

  it('testResponseRejectsOversizeDetailAndOtherText', async () => {
    const { slug, version } = await publish(doc([ear, { ...hear(), order: 1 }]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const over = FREE_TEXT_DEFAULT_MAX + 1
    const detail = await post(slug, version, {
      'ear_surgery.had': true,
      'ear_surgery.details': 'd'.repeat(over),
      hear: 'clinic',
    }).expect(422)
    expect(JSON.stringify(detail.body)).toContain('Answer is too long')
    expect(JSON.stringify(detail.body)).not.toContain('d'.repeat(20))
    const other = await post(slug, version, {
      'ear_surgery.had': false,
      hear: 'other',
      'hear.other': 'o'.repeat(over),
    }).expect(422)
    expect(other.body.errors).toEqual(
      expect.arrayContaining([{ questionId: 'hear.other', message: 'Answer is too long' }]),
    )
    expect(JSON.stringify(other.body)).not.toContain('o'.repeat(20))
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
    const ok = await post(slug, version, {
      'ear_surgery.had': false,
      hear: 'other',
      'hear.other': 'o'.repeat(FREE_TEXT_DEFAULT_MAX),
    }).expect(201)
    const storedOk = await stored(ok.body.responseId as number)
    expect(storedOk['hear.other']).toHaveLength(FREE_TEXT_DEFAULT_MAX)
  })

  it('guestSubmitRejectsOversizeDetail', async () => {
    const { slug } = await publish(doc([ear]))
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': true, 'ear_surgery.details': 'd'.repeat(4001) } })
      .expect(422)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
    expect(JSON.stringify(res.body)).not.toContain('d'.repeat(20))
  })

  it('testResponseRejectsDuplicateMultiSelectSubFieldCode', async () => {
    const { slug, version } = await publish(
      doc([
        {
          id: 'picks',
          type: 'composite',
          prompt: 'Picks',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            {
              id: 'which',
              type: 'multi_select',
              prompt: 'Which',
              required: true,
              options: [
                { code: 'often', label: 'Often' },
                { code: 'rare', label: 'Rare' },
              ],
            },
            { id: 'note', type: 'free_text', prompt: 'Note', required: false, multiline: false },
          ],
        },
      ]),
    )
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await post(slug, version, { 'picks.which': ['often', 'often'] }).expect(422)
    expect(res.body.errors).toEqual(
      expect.arrayContaining([{ questionId: 'picks.which', message: 'Duplicate option' }]),
    )
    expect(JSON.stringify(res.body)).not.toContain('often')
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('guestSubmitRejectsDuplicateMultiSelectSubFieldCode', async () => {
    const { slug } = await publish(
      doc([
        {
          id: 'picks',
          type: 'composite',
          prompt: 'Picks',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            {
              id: 'which',
              type: 'multi_select',
              prompt: 'Which',
              required: true,
              options: [
                { code: 'often', label: 'Often' },
                { code: 'rare', label: 'Rare' },
              ],
            },
            { id: 'note', type: 'free_text', prompt: 'Note', required: false, multiline: false },
          ],
        },
      ]),
    )
    const { guest, itemId } = await claim(slug)
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'picks.which': ['often', 'often'] } })
      .expect(422)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
    expect(JSON.stringify(res.body)).not.toContain('often')
  })

  it('compositeSubmitUsesPinnedDefinitionNotBodyVersion', async () => {
    const { slug, version } = await publish(doc([ear]))
    const staff = await post(
      slug,
      version,
      { 'ear_surgery.had': false, 'ear_surgery.secret': 'x' },
      { schemaVersion: 2 },
    ).expect(422)
    expect(staff.body.errors[0]?.questionId).toBe('_unknown')
    const { guest, itemId } = await claim(slug)
    const guestRes = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': false, 'ear_surgery.secret': 'x' }, schemaVersion: 2 })
      .expect(422)
    expect(guestRes.body.errors[0]?.questionId).toBe('_unknown')
  })

  it('unselectedOtherTextIsDroppedOnBothRoutes', async () => {
    const { slug, version } = await publish(doc([hear()]))
    const staff = await post(slug, version, { hear: 'clinic', 'hear.other': SENTINEL }).expect(201)
    const staffAnswers = await stored(staff.body.responseId as number)
    expect(staffAnswers.hear).toBe('clinic')
    expect(staffAnswers['hear.other']).toBeUndefined()
    expect(JSON.stringify(staff.body)).not.toContain(SENTINEL)
    const { guest, itemId } = await claim(slug)
    const guestRes = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { hear: 'clinic', 'hear.other': SENTINEL } })
      .expect(200)
    const row = await guestRow(itemId)
    expect(row.answers.hear).toBe('clinic')
    expect(row.answers['hear.other']).toBeUndefined()
    expect(JSON.stringify(guestRes.body)).not.toContain(SENTINEL)
  })

  it('testResponseRequiresDetailsWhenYes', async () => {
    const { slug, version } = await publish(doc([ear]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await post(slug, version, { 'ear_surgery.had': true }).expect(422)
    expect(res.body.errors).toEqual([
      { questionId: 'ear_surgery.details', message: 'This question is required' },
    ])
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('guestSubmitRequiresDetailsWhenYes', async () => {
    const { slug } = await publish(doc([ear]))
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': true } })
      .expect(422)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
  })

  it('hiddenRequiredDetailsMayBeAbsent', async () => {
    const { slug, version } = await publish(doc([ear]))
    await post(slug, version, { 'ear_surgery.had': false }).expect(201)
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': false } })
      .expect(200)
  })

  it('testResponseStoresNumberAndUnit', async () => {
    const { slug, version } = await publish(
      doc([
        {
          id: 'duration',
          type: 'composite',
          prompt: 'Duration',
          required: true,
          sectionId: 'main',
          order: 0,
          subFields: [
            { id: 'value', type: 'numeric', prompt: 'Value', required: true },
            {
              id: 'unit',
              type: 'single_select',
              prompt: 'Unit',
              required: true,
              options: [
                { code: 'years', label: 'Years' },
                { code: 'months', label: 'Months' },
              ],
            },
          ],
        },
      ]),
    )
    const res = await post(slug, version, { 'duration.value': 3, 'duration.unit': 'years' }).expect(
      201,
    )
    const answers = await stored(res.body.responseId as number)
    expect(answers['duration.value']).toBe(3)
    expect(answers['duration.unit']).toBe('years')
  })

  it('onsetWithoutModeIsRejectedOnBothRoutes', async () => {
    const { slug, version } = await publish(doc([onset]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    await post(slug, version, { 'onset.years': 4, 'onset.event': 'last spring' }).expect(422)
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'onset.years': 4, 'onset.event': 'last spring' } })
      .expect(422)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
  })

  it('testResponseRequiresOtherTextOnMultiSelect', async () => {
    const multi = {
      id: 'hear',
      type: 'multi_select',
      prompt: 'Hear',
      required: true,
      sectionId: 'main',
      order: 0,
      options: [
        { code: 'clinic', label: 'Clinic' },
        { code: 'other', label: 'Other', allowOther: true },
      ],
    }
    const { slug, version } = await publish(doc([multi]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    await post(slug, version, { hear: ['other'], 'hear.other': '  ' }).expect(422)
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
    const kept = await post(slug, version, { hear: ['clinic'], 'hear.other': SENTINEL }).expect(201)
    const answers = await stored(kept.body.responseId as number)
    expect(answers.hear).toEqual(['clinic'])
    expect(answers['hear.other']).toBeUndefined()
  })

  it('guestSubmitRequiresOtherTextOnMultiSelect', async () => {
    const { slug } = await publish(
      doc([
        {
          id: 'hear',
          type: 'multi_select',
          prompt: 'Hear',
          required: true,
          sectionId: 'main',
          order: 0,
          options: [
            { code: 'clinic', label: 'Clinic' },
            { code: 'other', label: 'Other', allowOther: true },
          ],
        },
      ]),
    )
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { hear: ['other'] } })
      .expect(422)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
  })

  it('parentRequiredDoesNotRequireAParentKey', async () => {
    const { slug, version } = await publish(
      doc([
        {
          ...ear,
          required: true,
          subFields: ear.subFields.map((sub) => ({ ...sub, required: false, showIf: undefined })),
        },
      ]),
    )
    const res = await post(slug, version, {}).expect(201)
    const answers = await stored(res.body.responseId as number)
    expect(answers.ear_surgery).toBeUndefined()
  })

  it('hiddenSiblingDoesNotOpenLaterSubField', async () => {
    const chain = {
      id: 'group',
      type: 'composite',
      prompt: 'Group',
      required: true,
      sectionId: 'main',
      order: 0,
      subFields: [
        {
          id: 'a',
          type: 'boolean',
          prompt: 'A',
          required: true,
          trueLabel: 'Yes',
          falseLabel: 'No',
        },
        {
          id: 'b',
          type: 'free_text',
          prompt: 'B',
          required: false,
          multiline: false,
          showIf: { operator: 'equals', path: 'group.a', value: true },
        },
        {
          id: 'c',
          type: 'numeric',
          prompt: 'C',
          required: false,
          showIf: { operator: 'equals', path: 'group.b', value: 'x' },
        },
      ],
    }
    const body = { 'group.a': false, 'group.b': 'x', 'group.c': 4 }
    const { slug, version } = await publish(doc([chain], score('group.c')))
    const staff = await post(slug, version, body).expect(201)
    const staffRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: staff.body.responseId as number,
    })
    expect(staffRow.answers).toEqual({ 'group.a': false })
    expect(staffRow.scores?.[0]?.value).toBe(0)
    const { guest, itemId } = await claim(slug)
    await guest.post(`/guest/items/${itemId}/submit`).send({ answers: body }).expect(200)
    const guestStored = await guestRow(itemId)
    expect(guestStored.answers).toEqual({ 'group.a': false })
    expect(guestStored.scores?.[0]?.value).toBe(0)
  })

  it('hiddenQuestionDoesNotOpenLaterQuestion', async () => {
    const questions = [
      { id: 'gate', type: 'boolean', prompt: 'Gate', required: true, sectionId: 'main', order: 0 },
      {
        id: 'hidden_note',
        type: 'free_text',
        prompt: 'Note',
        required: false,
        sectionId: 'main',
        order: 1,
        multiline: false,
        showIf: { operator: 'equals', path: 'gate', value: true },
      },
      {
        id: 'follow',
        type: 'numeric',
        prompt: 'Follow',
        required: false,
        sectionId: 'main',
        order: 2,
        showIf: { operator: 'equals', path: 'hidden_note', value: 'x' },
      },
    ]
    const body = { gate: false, hidden_note: 'x', follow: 4 }
    const { slug, version } = await publish(doc(questions, score('follow')))
    const staff = await post(slug, version, body).expect(201)
    const staffRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: staff.body.responseId as number,
    })
    expect(staffRow.answers).toEqual({ gate: false })
    expect(staffRow.scores?.[0]?.value).toBe(0)
    const { guest, itemId } = await claim(slug)
    await guest.post(`/guest/items/${itemId}/submit`).send({ answers: body }).expect(200)
    const guestStored = await guestRow(itemId)
    expect(guestStored.answers).toEqual({ gate: false })
    expect(guestStored.scores?.[0]?.value).toBe(0)
  })

  it('hiddenOtherTextDoesNotOpenLaterQuestion', async () => {
    const questions = [
      hear(),
      {
        id: 'follow',
        type: 'numeric',
        prompt: 'Follow',
        required: false,
        sectionId: 'main',
        order: 1,
        showIf: { operator: 'equals', path: 'hear.other', value: 'x' },
      },
    ]
    const body = { hear: 'clinic', 'hear.other': 'x', follow: 4 }
    const { slug, version } = await publish(doc(questions, score('follow')))
    const staff = await post(slug, version, body).expect(201)
    const staffRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: staff.body.responseId as number,
    })
    expect(staffRow.answers).toEqual({ hear: 'clinic' })
    expect(staffRow.scores?.[0]?.value).toBe(0)
    const { guest, itemId } = await claim(slug)
    await guest.post(`/guest/items/${itemId}/submit`).send({ answers: body }).expect(200)
    const guestStored = await guestRow(itemId)
    expect(guestStored.answers).toEqual({ hear: 'clinic' })
    expect(guestStored.scores?.[0]?.value).toBe(0)
  })

  it('hiddenCompositeSubFieldCannotRevealLaterQuestion', async () => {
    const questions = [
      {
        id: 'src',
        type: 'composite',
        prompt: 'Source',
        required: true,
        sectionId: 'main',
        order: 0,
        subFields: [
          {
            id: 'choice',
            type: 'single_select',
            prompt: 'Choice',
            required: true,
            options: [
              { code: 'yes', label: 'Yes' },
              { code: 'no', label: 'No' },
            ],
          },
          {
            id: 'extra',
            type: 'free_text',
            prompt: 'Extra',
            required: false,
            multiline: false,
            showIf: { operator: 'equals', path: 'src.choice', value: 'yes' },
          },
        ],
      },
      {
        id: 'follow',
        type: 'numeric',
        prompt: 'Follow',
        required: false,
        sectionId: 'main',
        order: 1,
        showIf: { operator: 'equals', path: 'src.extra', value: 'x' },
      },
    ]
    const body = { 'src.choice': 'no', 'src.extra': 'x', follow: 4 }
    const { slug, version } = await publish(doc(questions, score('follow')))
    const staff = await post(slug, version, body).expect(201)
    const staffRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: staff.body.responseId as number,
    })
    expect(staffRow.answers).toEqual({ 'src.choice': 'no' })
    expect(staffRow.scores?.[0]?.value).toBe(0)
    const { guest, itemId } = await claim(slug)
    await guest.post(`/guest/items/${itemId}/submit`).send({ answers: body }).expect(200)
    const guestStored = await guestRow(itemId)
    expect(guestStored.answers).toEqual({ 'src.choice': 'no' })
    expect(guestStored.scores?.[0]?.value).toBe(0)
  })

  it('hiddenEarlierQuestionCannotOpenSubField', async () => {
    const questions = [
      { id: 'gate', type: 'boolean', prompt: 'Gate', required: true, sectionId: 'main', order: 0 },
      {
        id: 'note',
        type: 'free_text',
        prompt: 'Note',
        required: false,
        sectionId: 'main',
        order: 1,
        multiline: false,
        showIf: { operator: 'equals', path: 'gate', value: true },
      },
      {
        id: 'followup',
        type: 'composite',
        prompt: 'Follow up',
        required: true,
        sectionId: 'main',
        order: 2,
        subFields: [
          { id: 'ready', type: 'boolean', prompt: 'Ready', required: false },
          {
            id: 'detail',
            type: 'free_text',
            prompt: 'Detail',
            required: true,
            multiline: false,
            showIf: { operator: 'equals', path: 'note', value: 'x' },
          },
        ],
      },
    ]
    const body = { gate: false, note: 'x', 'followup.detail': SENTINEL }
    const { slug, version } = await publish(doc(questions, score('followup.ready')))
    const staff = await post(slug, version, body).expect(201)
    const staffRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: staff.body.responseId as number,
    })
    expect(staffRow.answers).toEqual({ gate: false })
    expect(JSON.stringify(staffRow.answers)).not.toContain(SENTINEL)
    const { guest, itemId } = await claim(slug)
    await guest.post(`/guest/items/${itemId}/submit`).send({ answers: body }).expect(200)
    const guestStored = await guestRow(itemId)
    expect(guestStored.answers).toEqual({ gate: false })
  })

  it('hiddenCompositeDropsSubKeysAndAcceptsMissingRequired', async () => {
    const questions = [
      { id: 'show', type: 'boolean', prompt: 'Show', required: true, sectionId: 'main', order: 0 },
      { ...ear, order: 1, showIf: { operator: 'equals', path: 'show', value: true } },
    ]
    const body = { show: false, 'ear_surgery.had': SENTINEL }
    const { slug, version } = await publish(doc(questions))
    const staff = await post(slug, version, body).expect(201)
    const staffAnswers = await stored(staff.body.responseId as number)
    expect(staffAnswers).toEqual({ show: false })
    const { guest, itemId } = await claim(slug)
    await guest.post(`/guest/items/${itemId}/submit`).send({ answers: body }).expect(200)
    expect((await guestRow(itemId)).answers).toEqual({ show: false })
  })

  it('successfulSubmitAuditDetailsOmitAnswerText', async () => {
    const { slug, version } = await publish(doc([ear]))
    const before = await AppDataSource.getRepository(AuditLog).count()
    await post(slug, version, { 'ear_surgery.had': true, 'ear_surgery.details': SENTINEL }).expect(
      201,
    )
    const staffLogs = await AppDataSource.getRepository(AuditLog).find({
      order: { id: 'DESC' },
      take: 6,
    })
    const staffCreated = staffLogs.filter((row) => Number(row.id) > 0).slice(0, 4)
    expect(staffCreated.length).toBeGreaterThan(0)
    for (const row of staffCreated) {
      expect(JSON.stringify(row.details)).not.toContain(SENTINEL)
    }
    const saved = staffLogs.find((row) => row.action === WORKFLOW_AUDIT_ACTIONS.TEST_RESPONSE_SAVED)
    expect(saved?.details).toMatchObject({ slug, version, isTest: true })
    expect(JSON.stringify(saved?.details)).not.toContain(SENTINEL)
    const { guest, itemId } = await claim(slug)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'ear_surgery.had': true, 'ear_surgery.details': SENTINEL } })
      .expect(200)
    const guestLogs = await AppDataSource.getRepository(AuditLog).find({
      order: { id: 'DESC' },
      take: 8,
    })
    for (const row of guestLogs) {
      if (
        row.action === WORKFLOW_AUDIT_ACTIONS.ITEM_SUBMITTED ||
        row.action === WORKFLOW_AUDIT_ACTIONS.RESPONSE_SCORED
      ) {
        expect(JSON.stringify(row.details)).not.toContain(SENTINEL)
      }
    }
    expect(await AppDataSource.getRepository(AuditLog).count()).toBeGreaterThan(before)
  })

  it('subFieldWrongTypeAndUnknownCodeDoNotEcho', async () => {
    const { slug, version } = await publish(doc([onset]))
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const numeric = await post(slug, version, {
      'onset.mode': 'years',
      'onset.years': 'nope',
    }).expect(422)
    expect(JSON.stringify(numeric.body)).not.toContain('nope')
    const code = await post(slug, version, { 'onset.mode': 'maybe' }).expect(422)
    expect(JSON.stringify(code.body)).not.toContain('maybe')
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
    const { guest, itemId } = await claim(slug)
    const guestRes = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { 'onset.mode': 'maybe' } })
      .expect(422)
    expect(JSON.stringify(guestRes.body)).not.toContain('maybe')
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
  })

  it('guestDraftThenEmptySubmitLeavesRawBody', async () => {
    const { slug } = await publish(doc([ear]))
    const { guest, itemId } = await claim(slug)
    await guest
      .put(`/guest/items/${itemId}/response`)
      .send({ answers: { 'ear_surgery.had': true, 'ear_surgery.secret': SENTINEL } })
      .expect(200)
    await guest.post(`/guest/items/${itemId}/submit`).send({}).expect(422)
    const row = await guestRow(itemId)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
    expect(row.answers['ear_surgery.had']).toBe(true)
    expect(row.answers['ear_surgery.secret']).toBe(SENTINEL)
  })

  it('bodyOver100kbIsRejected', async () => {
    const bundle = await createLoggedInPlatformAdminClient(exchangeAuthorizationCode)
    vi.stubEnv('QUIVER_ENV', 'test')
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
    const admin = await AppDataSource.getRepository(User).findOneByOrFail({
      email: bundle.platformEmail,
    })
    const grants = AppDataSource.getRepository(OrgFeatureGrant)
    const already = await grants.findOneBy({
      orgId: admin.orgId,
      roleKey: 'platform_admin',
      featureKey: 'guest-workflow-access',
    })
    if (already == null) {
      await grants.save(
        grants.create({
          orgId: admin.orgId,
          roleKey: 'platform_admin',
          featureKey: 'guest-workflow-access',
          enabled: true,
        }),
      )
    } else if (!already.enabled) {
      already.enabled = true
      await grants.save(already)
    }
    const slug = generateSlug()
    const draft = await bundle.agent
      .post('/api/questionnaires')
      .send({
        slug,
        title: 'Cap',
        schema: doc([
          {
            id: 'note',
            type: 'free_text',
            prompt: 'Note',
            required: false,
            sectionId: 'main',
            order: 0,
            multiline: false,
          },
        ]),
      })
      .expect(201)
    await bundle.agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    const version = draft.body.version as number
    const huge = JSON.stringify({ answers: { note: 'a'.repeat(102401) } })
    expect(Buffer.byteLength(huge)).toBeGreaterThan(102400)
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    await bundle.agent
      .post(`/api/questionnaires/${slug}/${version}/test-response`)
      .set('Content-Type', 'application/json')
      .send(huge)
      .expect(413)
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
    const created = await bundle.agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(bundle.app)
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: created.body.assignmentSlug as string,
    })
    const ownerGrant = await grants.findOneBy({
      orgId: assignment.ownerOrgId,
      roleKey: 'platform_admin',
      featureKey: 'guest-workflow-access',
    })
    if (ownerGrant == null) {
      await grants.save(
        grants.create({
          orgId: assignment.ownerOrgId,
          roleKey: 'platform_admin',
          featureKey: 'guest-workflow-access',
          enabled: true,
        }),
      )
    } else if (!ownerGrant.enabled) {
      ownerGrant.enabled = true
      await grants.save(ownerGrant)
    }
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextIp())
      .send({ token: created.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .set('Content-Type', 'application/json')
      .send(huge)
      .expect(413)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).not.toBe('submitted')
    const small = await bundle.agent
      .post(`/api/questionnaires/${slug}/${version}/test-response`)
      .send({ answers: { note: 'ok' } })
      .expect(201)
    expect(small.body.responseId).toBeGreaterThan(0)
    const { guest: guest2, itemId: item2 } = await (async () => {
      const again = await bundle.agent
        .post('/api/questionnaires/test-assignment')
        .send({ definitionSlug: slug })
        .expect(201)
      const nextGuest = request.agent(bundle.app)
      await nextGuest
        .post('/guest/claim')
        .set('X-Forwarded-For', nextIp())
        .send({ token: again.body.grantToken })
        .expect(200)
      const nextPacket = await nextGuest.get('/guest/packet').expect(200)
      return { guest: nextGuest, itemId: nextPacket.body.items[0].id as number }
    })()
    await guest2
      .post(`/guest/items/${item2}/submit`)
      .send({ answers: { note: 'ok' } })
      .expect(200)
  })
})
