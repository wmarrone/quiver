import { createRequire } from 'node:module'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'

const requireFromApi = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const cookieParser = requireFromApi('cookie-parser')
const express = requireFromApi('express')
const session = requireFromApi('express-session')
import {
  PLATFORM_ORG_TYPE_CODE,
  STUB_WORKFLOW_DEFINITION_SLUGS,
  generateSlug,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { User } from '../../../apps/api/src/entities/User'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../../apps/api/src/entities/WorkflowDefinition'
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
import {
  EMPTY_QUESTIONNAIRE_SCHEMA_JSON,
  LEGACY_STUB_SCHEMA_JSON,
  QuestionnaireDotPathFormat1745645100122,
  TEST_ALL_TYPES_AFTER_JSON,
  TEST_ALL_TYPES_BEFORE_JSON,
} from '../../../apps/api/src/migrations/1745645100122-QuestionnaireDotPathFormat'
import { describeDb } from '../setup'

const shapeSchema = {
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  questions: [
    {
      id: 'flag',
      type: 'boolean',
      prompt: 'Flag',
      required: true,
      sectionId: 'main',
      order: 0,
      trueLabel: 'Yes',
      falseLabel: 'No',
    },
    {
      id: 'count',
      type: 'numeric',
      prompt: 'Count',
      required: true,
      sectionId: 'main',
      order: 1,
    },
    {
      id: 'choice',
      type: 'single_select',
      prompt: 'Choice',
      required: true,
      sectionId: 'main',
      order: 2,
      options: [
        { code: 'yes', label: 'Yes' },
        { code: 'no', label: 'No' },
      ],
    },
    {
      id: 'picks',
      type: 'multi_select',
      prompt: 'Picks',
      required: true,
      sectionId: 'main',
      order: 3,
      options: [
        { code: 'often', label: 'Often' },
        { code: 'rare', label: 'Rare' },
      ],
    },
    {
      id: 'note',
      type: 'free_text',
      prompt: 'Note',
      required: false,
      sectionId: 'main',
      order: 4,
      multiline: false,
    },
    {
      id: 'hidden',
      type: 'free_text',
      prompt: 'Hidden detail',
      required: true,
      sectionId: 'main',
      order: 5,
      multiline: false,
      showIf: { operator: 'equals', path: 'choice', value: 'yes' },
    },
  ],
} as const

const validAnswers = {
  flag: true,
  count: 1,
  choice: 'no',
  picks: ['often'],
}

let nextClaimOctet = 20

function nextClaimForwardedFor(): string {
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
  app.use(express.json({ limit: '1mb' }))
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

async function publishShape(
  agent: ReturnType<typeof request.agent>,
  schema: unknown = shapeSchema,
): Promise<{ slug: string; version: number; id: number }> {
  const slug = generateSlug()
  const draft = await agent
    .post('/api/questionnaires')
    .send({ slug, title: 'Shape', schema })
    .expect(201)
  await agent
    .post(`/api/questionnaires/${slug}/publish`)
    .send({ version: draft.body.version })
    .expect(200)
  const row = await AppDataSource.getRepository(WorkflowDefinition).findOneByOrFail({
    slug,
    version: draft.body.version as number,
  })
  return { slug, version: row.version, id: row.id }
}

describeDb('questionnaire dot-path format', () => {
  let org: Org
  let user: User
  let principal: Principal
  let agent: ReturnType<typeof request.agent>
  let shape: { slug: string; version: number }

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
    user.email = `q-shape-${generateSlug()}@ex.com`
    user.firstName = 'Q'
    user.lastName = 'Shape'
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
    shape = await publishShape(agent)
  })

  function postAnswers(answers: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    return agent
      .post(`/api/questionnaires/${shape.slug}/${shape.version}/test-response`)
      .send({ answers, ...extra })
  }

  async function claimShape(): Promise<{
    guest: ReturnType<typeof request.agent>
    itemId: number
  }> {
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: shape.slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: createRes.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    return { guest, itemId: packet.body.items[0].id as number }
  }

  it('submitRejectsUnknownPath', async () => {
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await postAnswers({ ...validAnswers, stray: 'nope' }).expect(422)
    expect(res.body.errors).toEqual([
      { questionId: '_unknown', message: 'Unknown answer key', count: 1 },
    ])
    expect(JSON.stringify(res.body)).not.toContain('stray')
    expect(JSON.stringify(res.body)).not.toContain('nope')
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
    const after = await postAnswers(validAnswers).expect(201)
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before + 1)
    expect(after.body.responseId).toBeGreaterThan(0)
  })

  it('submitDropsHiddenPath', async () => {
    const res = await postAnswers({ ...validAnswers, hidden: 'secret text' }).expect(201)
    const row = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: res.body.responseId as number,
    })
    expect(row.answers.hidden).toBeUndefined()
    expect(row.answers.choice).toBe('no')
  })

  it('submitRejectsWrongAnswerType', async () => {
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await postAnswers({ ...validAnswers, count: 'nope' }).expect(422)
    expect(JSON.stringify(res.body)).not.toContain('nope')
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('submitRejectsUnknownOptionCode', async () => {
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await postAnswers({ ...validAnswers, choice: 'maybe' }).expect(422)
    expect(JSON.stringify(res.body)).not.toContain('maybe')
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('submitRejectsDuplicateMultiSelectCode', async () => {
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const res = await postAnswers({ ...validAnswers, picks: ['often', 'often', 'often'] }).expect(
      422,
    )
    expect(res.body.errors).toEqual(
      expect.arrayContaining([{ questionId: 'picks', message: 'Duplicate option' }]),
    )
    expect(JSON.stringify(res.body)).not.toContain('often')
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('submitRejectsOversizeFreeTextWithoutMaxLength', async () => {
    const accepted = await postAnswers({ ...validAnswers, note: 'a'.repeat(4000) }).expect(201)
    expect(accepted.body.responseId).toBeGreaterThan(0)
    const before = await AppDataSource.getRepository(WorkflowResponse).count()
    const rejected = await postAnswers({ ...validAnswers, note: 'b'.repeat(4001) }).expect(422)
    expect(JSON.stringify(rejected.body)).not.toContain('b'.repeat(20))
    expect(await AppDataSource.getRepository(WorkflowResponse).count()).toBe(before)
  })

  it('submitRejectsPrototypeKeys', async () => {
    for (const key of ['constructor', '__proto__', 'toString']) {
      const res = await postAnswers({ ...validAnswers, [key]: 'x' }).expect(422)
      expect(JSON.stringify(res.body)).not.toContain(key)
    }
  })

  it('submitRejectsMissingRequired', async () => {
    await postAnswers({ ...validAnswers, choice: 'yes' }).expect(422)
    const res = await postAnswers({ ...validAnswers, choice: 'no' }).expect(201)
    expect(res.body.responseId).toBeGreaterThan(0)
  })

  it('unknownKeyErrorDoesNotEcho', async () => {
    const res = await postAnswers({ ...validAnswers, alpha: 'one', beta: 'two' }).expect(422)
    expect(res.body.errors).toEqual([
      { questionId: '_unknown', message: 'Unknown answer key', count: 2 },
    ])
    const body = JSON.stringify(res.body)
    expect(body).not.toContain('alpha')
    expect(body).not.toContain('beta')
    expect(body).not.toContain('one')
    expect(body).not.toContain('two')
  })

  it('pinnedDefinitionIgnoresBodySchemaVersion', async () => {
    const staff = await postAnswers({ ...validAnswers, extra: 1 }, { schemaVersion: 2 }).expect(422)
    expect(staff.body.errors).toEqual([
      { questionId: '_unknown', message: 'Unknown answer key', count: 1 },
    ])
    const { guest, itemId } = await claimShape()
    const guestRes = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { ...validAnswers, extra: 1 }, schemaVersion: 2 })
      .expect(422)
    expect(guestRes.body.errors).toEqual([
      { questionId: '_unknown', message: 'Unknown answer key', count: 1 },
    ])
  })

  it('guestSubmitRejectsUnknownPathAndBadValue', async () => {
    const { guest, itemId } = await claimShape()
    const res = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({
        answers: { ...validAnswers, stray: 'kept', count: 'nope', choice: 'maybe' },
      })
      .expect(422)
    const body = JSON.stringify(res.body)
    expect(body).not.toContain('stray')
    expect(body).not.toContain('kept')
    expect(body).not.toContain('nope')
    expect(body).not.toContain('maybe')
    const row = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(row.status).toBe('in_progress')
    expect(row.scores).toBeNull()
    expect(item.status).not.toBe('submitted')
  })

  it('submitDropsDependentOfHiddenPath', async () => {
    const chain = {
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'gate',
          type: 'single_select',
          prompt: 'Gate',
          required: true,
          sectionId: 'main',
          order: 0,
          options: [
            { code: 'yes', label: 'Yes' },
            { code: 'no', label: 'No' },
          ],
        },
        {
          id: 'detail',
          type: 'free_text',
          prompt: 'Detail',
          required: false,
          sectionId: 'main',
          order: 1,
          multiline: false,
          showIf: { operator: 'equals', path: 'gate', value: 'yes' },
        },
        {
          id: 'follow',
          type: 'free_text',
          prompt: 'Follow',
          required: false,
          sectionId: 'main',
          order: 2,
          multiline: false,
          showIf: { operator: 'not_equals', path: 'detail', value: 'skip' },
        },
      ],
    }
    const published = await publishShape(agent, chain)
    const answers = { gate: 'no', detail: 'show-me', follow: 'leak' }
    const staff = await agent
      .post(`/api/questionnaires/${published.slug}/${published.version}/test-response`)
      .send({ answers })
      .expect(201)
    const staffRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: staff.body.responseId as number,
    })
    expect(staffRow.answers).toEqual({ gate: 'no' })

    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: published.slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: createRes.body.grantToken })
      .expect(200)
    const guestItemId = (await guest.get('/guest/packet').expect(200)).body.items[0].id as number
    await guest.post(`/guest/items/${guestItemId}/submit`).send({ answers }).expect(200)
    const guestRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: guestItemId,
    })
    expect(guestRow.answers).toEqual({ gate: 'no' })
  })

  it('guestSubmitValidatesPinnedVersion', async () => {
    const pinned = await publishShape(agent, {
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'flag',
          type: 'boolean',
          prompt: 'Flag',
          required: true,
          sectionId: 'main',
          order: 0,
          trueLabel: 'Yes',
          falseLabel: 'No',
        },
      ],
    })
    const createRes = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: pinned.slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: createRes.body.grantToken })
      .expect(200)
    const itemId = (await guest.get('/guest/packet').expect(200)).body.items[0].id as number
    await agent
      .post('/api/questionnaires')
      .send({
        slug: pinned.slug,
        title: 'Shape newer',
        schema: {
          schemaVersion: 1,
          sections: [{ id: 'main', title: 'Main', order: 0 }],
          questions: [
            {
              id: 'flag',
              type: 'boolean',
              prompt: 'Flag',
              required: true,
              sectionId: 'main',
              order: 0,
              trueLabel: 'Yes',
              falseLabel: 'No',
            },
            {
              id: 'added',
              type: 'free_text',
              prompt: 'Added',
              required: true,
              sectionId: 'main',
              order: 1,
              multiline: false,
            },
          ],
        },
      })
      .expect(201)
    await agent.post(`/api/questionnaires/${pinned.slug}/publish`).send({}).expect(200)
    const rejected = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { flag: true, added: 'extra' } })
      .expect(422)
    expect(JSON.stringify(rejected.body)).not.toContain('added')
    expect(JSON.stringify(rejected.body)).not.toContain('extra')
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { flag: true } })
      .expect(200)
  })

  it('publishDoesNotRewriteOpenDraftDefinitionId', async () => {
    const published = await publishShape(agent, {
      schemaVersion: 1,
      sections: [{ id: 'main', title: 'Main', order: 0 }],
      questions: [
        {
          id: 'flag',
          type: 'boolean',
          prompt: 'Flag',
          required: false,
          sectionId: 'main',
          order: 0,
          trueLabel: 'Yes',
          falseLabel: 'No',
        },
      ],
    })
    const claimedRes = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Claimed',
        recipientEmail: 'claimed@example.com',
        verificationPolicy: 'none',
        items: [{ definitionSlug: published.slug, isRequired: true }],
      })
      .expect(201)
    const progressRes = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Progress',
        recipientEmail: 'progress@example.com',
        verificationPolicy: 'none',
        items: [{ definitionSlug: published.slug, isRequired: true }],
      })
      .expect(201)
    const claimedItemId = claimedRes.body.items[0].id as number
    const progressItemId = progressRes.body.items[0].id as number
    await AppDataSource.getRepository(WorkflowAssignment).update(
      { slug: claimedRes.body.slug as string },
      { status: 'claimed' },
    )
    await AppDataSource.getRepository(WorkflowAssignment).update(
      { slug: progressRes.body.slug as string },
      { status: 'in_progress' },
    )
    const answers = { flag: true }
    await AppDataSource.getRepository(WorkflowResponse).save(
      AppDataSource.getRepository(WorkflowResponse).create({
        workflowAssignmentItemId: progressItemId,
        answers,
        status: 'in_progress',
        isTest: false,
        scores: null,
        scoringProvenance: null,
        submittedAt: null,
      }),
    )
    const beforeClaimed = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail(
      {
        id: claimedItemId,
      },
    )
    const beforeProgress = await AppDataSource.getRepository(
      WorkflowAssignmentItem,
    ).findOneByOrFail({
      id: progressItemId,
    })
    await agent
      .post('/api/questionnaires')
      .send({
        slug: published.slug,
        title: 'Next',
        schema: {
          schemaVersion: 1,
          sections: [{ id: 'main', title: 'Main', order: 0 }],
          questions: [
            {
              id: 'flag',
              type: 'boolean',
              prompt: 'Flag changed',
              required: false,
              sectionId: 'main',
              order: 0,
              trueLabel: 'Yes',
              falseLabel: 'No',
            },
          ],
        },
      })
      .expect(201)
    await agent.post(`/api/questionnaires/${published.slug}/publish`).send({}).expect(200)
    const afterClaimed = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: claimedItemId,
    })
    const afterProgress = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail(
      {
        id: progressItemId,
      },
    )
    const afterAnswers = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: progressItemId,
    })
    expect(afterClaimed.workflowDefinitionId).toBe(beforeClaimed.workflowDefinitionId)
    expect(afterClaimed.definitionVersion).toBe(beforeClaimed.definitionVersion)
    expect(afterProgress.workflowDefinitionId).toBe(beforeProgress.workflowDefinitionId)
    expect(afterProgress.definitionVersion).toBe(beforeProgress.definitionVersion)
    expect(afterAnswers.answers).toEqual(answers)
    const publishedRows = await AppDataSource.getRepository(WorkflowDefinition).find({
      where: { slug: published.slug, status: 'published' },
    })
    const newer = publishedRows.find((row) => row.version !== beforeClaimed.definitionVersion)
    expect(newer).toBeDefined()
    expect(newer?.id).not.toBe(beforeClaimed.workflowDefinitionId)
    expect(newer?.status).toBe('published')
  })

  it('pinnedInProgressIntakeSubmitRejectsOldAnswerKeys', async () => {
    const createRes = await agent
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Intake',
        recipientEmail: 'intake@example.com',
        verificationPolicy: 'none',
        items: [{ definitionSlug: STUB_WORKFLOW_DEFINITION_SLUGS.intake, isRequired: true }],
      })
      .expect(201)
    const itemId = createRes.body.items[0].id as number
    await AppDataSource.getRepository(WorkflowAssignment).update(
      { slug: createRes.body.slug as string },
      { status: 'in_progress' },
    )
    const stored = { leftover: 'old' }
    await AppDataSource.getRepository(WorkflowResponse).save(
      AppDataSource.getRepository(WorkflowResponse).create({
        workflowAssignmentItemId: itemId,
        answers: stored,
        status: 'in_progress',
        isTest: false,
        scores: null,
        scoringProvenance: null,
        submittedAt: null,
      }),
    )
    const grantRes = await agent
      .post(`/api/workflows/assignments/${createRes.body.slug}/grants`)
      .send({ sendEmail: false })
      .expect(201)
    const token = new URL(grantRes.body.devLinkUrl as string).searchParams.get('t')
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token })
      .expect(200)
    await guest.post(`/guest/items/${itemId}/submit`).expect(422)
    const row = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(row.status).toBe('in_progress')
    expect(item.status).not.toBe('submitted')
    expect(row.answers).toEqual(stored)
  })

  it('definitionMigrationUpdatesGuardedRowsOnly', async () => {
    const migration = new QuestionnaireDotPathFormat1745645100122()
    const queryRunner = AppDataSource.createQueryRunner()
    await queryRunner.connect()
    try {
      const setSchema = async (slug: string, json: string) => {
        await queryRunner.query(
          'UPDATE `workflow_definition` SET `schema` = CAST(? AS JSON) WHERE `slug` = ? AND `version` = 1',
          [json, slug],
        )
      }
      const readSchema = async (slug: string) => {
        const rows = (await queryRunner.query(
          'SELECT `schema` FROM `workflow_definition` WHERE `slug` = ? AND `version` = 1',
          [slug],
        )) as Array<{ schema: unknown }>
        return rows[0]?.schema
      }
      const restoreCatalog = async () => {
        await setSchema('stub-patient-intake', EMPTY_QUESTIONNAIRE_SCHEMA_JSON)
        await setSchema('stub-consulting', EMPTY_QUESTIONNAIRE_SCHEMA_JSON)
        await setSchema('test-all-types', TEST_ALL_TYPES_AFTER_JSON)
      }
      await setSchema('stub-patient-intake', LEGACY_STUB_SCHEMA_JSON)
      await setSchema('stub-consulting', LEGACY_STUB_SCHEMA_JSON)
      await setSchema('test-all-types', TEST_ALL_TYPES_BEFORE_JSON)
      const neither = JSON.stringify({
        schemaVersion: 1,
        sections: [{ id: 'other', title: 'Other', order: 0 }],
        questions: [],
      })
      const neitherSlug = generateSlug()
      await queryRunner.query(
        `INSERT INTO \`workflow_definition\`
          (\`slug\`, \`version\`, \`title\`, \`schema\`, \`is_phi\`, \`status\`, \`owner_org_id\`, \`created_at\`, \`updated_at\`)
         VALUES (?, 1, 'Neither', CAST(? AS JSON), 0, 'published', NULL, NOW(3), NOW(3))`,
        [neitherSlug, neither],
      )
      await migration.up(queryRunner)
      expect(JSON.parse(JSON.stringify(await readSchema('stub-patient-intake')))).toEqual(
        JSON.parse(EMPTY_QUESTIONNAIRE_SCHEMA_JSON),
      )
      expect(JSON.parse(JSON.stringify(await readSchema('stub-consulting')))).toEqual(
        JSON.parse(EMPTY_QUESTIONNAIRE_SCHEMA_JSON),
      )
      expect(JSON.parse(JSON.stringify(await readSchema('test-all-types')))).toEqual(
        JSON.parse(TEST_ALL_TYPES_AFTER_JSON),
      )
      const progress = await AppDataSource.getRepository(WorkflowResponse).find({ take: 1 })
      const beforeAnswers = progress[0] == null ? null : JSON.stringify(progress[0].answers)
      await migration.up(queryRunner)
      expect(JSON.parse(JSON.stringify(await readSchema('test-all-types')))).toEqual(
        JSON.parse(TEST_ALL_TYPES_AFTER_JSON),
      )
      if (progress[0] != null && beforeAnswers != null) {
        const again = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
          id: progress[0].id,
        })
        expect(JSON.stringify(again.answers)).toBe(beforeAnswers)
      }
      await setSchema('test-all-types', neither)
      await migration.up(queryRunner)
      expect(JSON.parse(JSON.stringify(await readSchema('test-all-types')))).toEqual(
        JSON.parse(neither),
      )
      await setSchema('test-all-types', TEST_ALL_TYPES_AFTER_JSON)
      await migration.down(queryRunner)
      expect(JSON.parse(JSON.stringify(await readSchema('stub-patient-intake')))).toEqual(
        JSON.parse(LEGACY_STUB_SCHEMA_JSON),
      )
      expect(JSON.parse(JSON.stringify(await readSchema('test-all-types')))).toEqual(
        JSON.parse(TEST_ALL_TYPES_BEFORE_JSON),
      )
      await setSchema('stub-consulting', neither)
      await migration.down(queryRunner)
      expect(JSON.parse(JSON.stringify(await readSchema('stub-consulting')))).toEqual(
        JSON.parse(neither),
      )
      await queryRunner.query('DELETE FROM `workflow_definition` WHERE `slug` = ?', [neitherSlug])
      await restoreCatalog()
    } finally {
      const restore = async (slug: string, json: string) => {
        await queryRunner.query(
          'UPDATE `workflow_definition` SET `schema` = CAST(? AS JSON) WHERE `slug` = ? AND `version` = 1',
          [json, slug],
        )
      }
      await restore('stub-patient-intake', EMPTY_QUESTIONNAIRE_SCHEMA_JSON).catch(() => undefined)
      await restore('stub-consulting', EMPTY_QUESTIONNAIRE_SCHEMA_JSON).catch(() => undefined)
      await restore('test-all-types', TEST_ALL_TYPES_AFTER_JSON).catch(() => undefined)
      await queryRunner.release()
    }
  })
})
