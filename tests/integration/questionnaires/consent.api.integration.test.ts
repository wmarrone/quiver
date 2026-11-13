import { createRequire } from 'node:module'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'
import { createHash } from 'node:crypto'
import type { Connection } from 'mysql2/promise'

const requireFromApi = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const cookieParser = requireFromApi('cookie-parser')
const express = requireFromApi('express')
const session = requireFromApi('express-session')
import {
  PLATFORM_ORG_TYPE_CODE,
  canonicalConsentText,
  generateSlug,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import {
  CONSENT_PURGE_DB_USER,
  consentPurgeTestAllowed,
} from '../../../apps/api/src/services/consent/consentPurgeUser'
import { ConsentDecision } from '../../../apps/api/src/entities/ConsentDecision'
import { ConsentDocumentVersion } from '../../../apps/api/src/entities/ConsentDocumentVersion'
import { ConsentServed } from '../../../apps/api/src/entities/ConsentServed'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowResponse } from '../../../apps/api/src/entities/WorkflowResponse'
import { ConsentDocuments1745645100130 } from '../../../apps/api/src/migrations/1745645100130-ConsentDocuments'
import { writeConsentDecisions } from '../../../apps/api/src/services/consent/consentResponseService'
import { submitGuestItem } from '../../../apps/api/src/services/guest/guestPacketService'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { User } from '../../../apps/api/src/entities/User'
import { createAuditContextMiddleware } from '../../../apps/api/src/middleware/auditContext'
import { createOrgContextMiddleware } from '../../../apps/api/src/middleware/orgContext'
import {
  createConsentDocumentsRouter,
  createConsentRecordsRouter,
} from '../../../apps/api/src/routes/consent'
import { createGuestRouter } from '../../../apps/api/src/routes/guest'
import { createQuestionnairesRouter } from '../../../apps/api/src/routes/questionnaires'
import { createTypeOrmSessionStore } from '../../../apps/api/src/session/typeOrmSessionStore'
import { getGuestSessionCookieName } from '../../../apps/api/src/config/env'
import { sessionCookieConfig } from '../../../apps/api/src/app'
import type { Principal } from '../../../apps/api/src/types/principal'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { describeDb } from '../setup'

let nextClaimOctet = 40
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
    roleKeys: roleKeysForUser(PLATFORM_ORG_TYPE_CODE, true, false),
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
  app.use('/api/consent-documents', createConsentDocumentsRouter(AppDataSource))
  app.use('/api/consent-records', createConsentRecordsRouter(AppDataSource))
  app.use('/guest', guestSession, createGuestRouter(AppDataSource))
  return app
}

const consentSchema = (documentKey: string, required: boolean) => ({
  schemaVersion: 1,
  sections: [{ id: 'main', title: 'Main', order: 0 }],
  questions: [
    {
      id: 'choice',
      type: 'consent',
      prompt: 'Consent',
      documentKey,
      required,
      sectionId: 'main',
      order: 0,
    },
  ],
})

describeDb('questionnaire consent', () => {
  let org: Org
  let author: User
  let approver: User
  let current: Principal
  let agent: ReturnType<typeof request.agent>

  beforeEach(() => {
    vi.stubEnv('QUIVER_ENV', 'test')
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  beforeAll(async () => {
    org = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Consent ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    author = await AppDataSource.getRepository(User).save(
      Object.assign(new User(), {
        email: `consent-a-${generateSlug()}@ex.com`,
        firstName: 'A',
        lastName: 'Author',
        orgId: org.id,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        deactivatedAt: null,
      }),
    )
    approver = await AppDataSource.getRepository(User).save(
      Object.assign(new User(), {
        email: `consent-b-${generateSlug()}@ex.com`,
        firstName: 'B',
        lastName: 'Approver',
        orgId: org.id,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        deactivatedAt: null,
      }),
    )
    const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
    for (const featureKey of [
      'guest-workflow-access',
      'intake.consent',
      'consent.author',
      'consent.approve',
      'consent.withdraw',
    ]) {
      await grantRepo.save(
        grantRepo.create({ orgId: org.id, roleKey: 'platform_admin', featureKey, enabled: true }),
      )
    }
    current = operatorPrincipal(author.id, org.id, org.slug)
    agent = request.agent(makeTestApp(() => current))
  })

  async function publishConsent(documentKey: string, consentType: string) {
    const created = await agent
      .post('/api/consent-documents')
      .send({
        documentKey,
        consentType,
        title: ' Notice ',
        summary: 'Short',
        body: 'Full text',
        scope: 'platform',
      })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${created.body.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(409)
    current = operatorPrincipal(approver.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${created.body.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    const published = await agent
      .post(`/api/consent-documents/${created.body.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    return { slug: created.body.slug as string, version: published.body.versionNumber as number }
  }

  it('requires a separate approver and pins the normalized text', async () => {
    const key = `npp_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    expect(doc.version).toBe(1)
    const blocked = await agent.post('/api/questionnaires').send({
      slug: generateSlug(),
      title: 'Needs consent',
      schema: consentSchema('missing_key', true),
    })
    expect(blocked.status).toBe(201)
    const publishMissing = await agent
      .post(`/api/questionnaires/${blocked.body.slug}/publish`)
      .send({ version: blocked.body.version })
    expect(publishMissing.status).toBe(409)

    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Intake', schema: consentSchema(key, true) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)

    const signatureKey = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(signatureKey, 'treatment')
    const sig = generateSlug()
    const sigDraft = await agent
      .post('/api/questionnaires')
      .send({ slug: sig, title: 'Sig', schema: consentSchema(signatureKey, true) })
      .expect(201)
    const sigPublish = await agent
      .post(`/api/questionnaires/${sig}/publish`)
      .send({ version: sigDraft.body.version })
    expect(sigPublish.status).toBe(409)

    const assignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: assignment.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const item = await guest.get(`/guest/items/${itemId}`).expect(200)
    expect(item.body.consent.choice.title).toBe('Notice')
    const seen = {
      choice: {
        version: item.body.consent.choice.versionNumber,
        contentHash: item.body.consent.choice.contentHash,
      },
    }
    const declined = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { choice: 'decline' }, consentSeen: seen })
    expect(declined.status).toBe(422)
    expect(declined.body.errors).toEqual(
      expect.arrayContaining([{ questionId: 'choice', message: 'This question is required' }]),
    )
    const agreed = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { choice: 'agree' }, consentSeen: seen })
      .expect(200)
    expect(agreed.body.submitted).toBe(true)
    const decision = await AppDataSource.getRepository(ConsentDecision).findOneByOrFail({
      questionId: 'choice',
    })
    const expected = createHash('sha256')
      .update(canonicalConsentText('Notice', 'Short', 'Full text'), 'utf8')
      .digest('hex')
    expect(decision.contentHash).toBe(expected)
    const copy = await guest.get(`/guest/items/${itemId}/consent-copy`).expect(200)
    expect(copy.text).toContain('Decision: I agree')
    expect(copy.headers['content-type']).toContain('text/plain')
  })

  it('refuses app updates and allows only the test purge user to delete', async () => {
    expect(consentPurgeTestAllowed(process.env.DB_HOST)).toBe(true)
    const password = `${generateSlug()}${generateSlug()}`
    const database = process.env.DB_NAME ?? 'quiver_test'
    const hosts = ['%', 'localhost']
    for (const host of hosts) {
      await AppDataSource.query(`DROP USER IF EXISTS '${CONSENT_PURGE_DB_USER}'@'${host}'`)
    }
    const mysql = requireFromApi('mysql2/promise') as {
      createConnection: (options: {
        host: string
        port: number
        user: string
        password: string
        database: string
      }) => Promise<Connection>
    }
    let purge: Connection | undefined
    try {
      await expect(
        AppDataSource.query('UPDATE consent_document_version SET title = ? WHERE id > 0', [
          'changed',
        ]),
      ).rejects.toThrow(/append-only/)
      for (const host of hosts) {
        await AppDataSource.query(
          `CREATE USER '${CONSENT_PURGE_DB_USER}'@'${host}' IDENTIFIED BY '${password}'`,
        )
        await AppDataSource.query(
          `GRANT DELETE ON \`${database}\`.consent_document_version TO '${CONSENT_PURGE_DB_USER}'@'${host}'`,
        )
        await AppDataSource.query(
          `GRANT SELECT, DELETE ON \`${database}\`.consent_served TO '${CONSENT_PURGE_DB_USER}'@'${host}'`,
        )
      }
      await AppDataSource.query(
        `INSERT INTO consent_served (workflow_response_id, question_id, consent_document_version_id, content_hash, served_at)
         SELECT r.id, 'purge_probe', v.id, v.content_hash, NOW(3)
         FROM workflow_response r
         JOIN consent_document_version v ON v.id = (
           SELECT consent_document_version_id FROM consent_decision ORDER BY id DESC LIMIT 1
         )
         ORDER BY r.id DESC
         LIMIT 1`,
      )
      purge = await mysql.createConnection({
        host: process.env.DB_HOST ?? '127.0.0.1',
        port: Number(process.env.DB_PORT ?? '3306'),
        user: CONSENT_PURGE_DB_USER,
        password,
        database,
      })
      await expect(
        purge.query('UPDATE consent_document_version SET title = ? WHERE id > 0', ['changed']),
      ).rejects.toThrow(/append-only|denied/)
      const [deleted] = await purge.query(
        `DELETE FROM consent_served WHERE question_id = 'purge_probe'`,
      )
      expect((deleted as { affectedRows?: number }).affectedRows ?? 0).toBeGreaterThan(0)
      await expect(
        AppDataSource.query('DELETE FROM consent_decision WHERE id > 0'),
      ).rejects.toThrow(/append-only/)
      await expect(
        AppDataSource.query('UPDATE consent_decision SET decision = ? WHERE id > 0', ['decline']),
      ).rejects.toThrow(/append-only/)
    } finally {
      await purge?.end()
      for (const host of hosts) {
        await AppDataSource.query(`DROP USER IF EXISTS '${CONSENT_PURGE_DB_USER}'@'${host}'`)
      }
    }
  })

  it('stores an optional decline, omits a blank optional consent, and refuses a reused approval', async () => {
    const key = `opt_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Optional', schema: consentSchema(key, false) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)

    const assignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: assignment.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const opened = await guest.get(`/guest/items/${itemId}`).expect(200)
    const seen = {
      choice: {
        version: opened.body.consent.choice.versionNumber,
        contentHash: opened.body.consent.choice.contentHash,
      },
    }
    const omitted = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: {}, consentSeen: seen })
      .expect(200)
    expect(omitted.body.consentCopy).toBeUndefined()
    await guest.get(`/guest/items/${itemId}/consent-copy`).expect(404)

    const again = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest2 = request.agent(makeTestApp(() => undefined))
    await guest2
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: again.body.grantToken })
      .expect(200)
    const packet2 = await guest2.get('/guest/packet').expect(200)
    const item2 = packet2.body.items[0].id as number
    const opened2 = await guest2.get(`/guest/items/${item2}`).expect(200)
    const declined = await guest2
      .post(`/guest/items/${item2}/submit`)
      .send({
        answers: { choice: 'decline' },
        consentSeen: {
          choice: {
            version: opened2.body.consent.choice.versionNumber,
            contentHash: opened2.body.consent.choice.contentHash,
          },
        },
      })
      .expect(200)
    expect(declined.body.submitted).toBe(true)
    const decision = await AppDataSource.getRepository(ConsentDecision).findOne({
      where: { questionId: 'choice', decision: 'decline' },
      order: { id: 'DESC' },
    })
    expect(decision?.contentHash).toBe(opened2.body.consent.choice.contentHash)

    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Other text', scope: 'platform' })
      .expect(200)
    current = operatorPrincipal(approver.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Full text', scope: 'platform' })
      .expect(200)
    const reused = await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
    expect(reused.status).toBe(409)
  })

  it('refuses a non-operator on a platform document and a caller without the grant', async () => {
    const key = `acl_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
    await grantRepo.save(
      grantRepo.create({
        orgId: org.id,
        roleKey: 'outsider',
        featureKey: 'consent.author',
        enabled: true,
      }),
    )
    const outsider = testPrincipal({
      userId: author.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: false,
      isProvider: false,
      roleKeys: ['outsider'],
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: false,
      canAccessPhi: false,
    })
    current = outsider
    await agent.get(`/api/consent-documents/${doc.slug}`).expect(403)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Full text', scope: 'platform' })
      .expect(403)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(403)
    current = operatorPrincipal(author.id, org.id, org.slug)
  })

  it('forces a new decision after publish and writes no evidence for an admin test response', async () => {
    const key = `rev_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Revise', schema: consentSchema(key, true) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    const assignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: assignment.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const opened = await guest.get(`/guest/items/${itemId}`).expect(200)
    const stale = {
      choice: {
        version: opened.body.consent.choice.versionNumber,
        contentHash: opened.body.consent.choice.contentHash,
      },
    }
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Revised text', scope: 'platform' })
      .expect(200)
    current = operatorPrincipal(approver.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    const staleSubmit = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { choice: 'agree' }, consentSeen: stale })
    expect(staleSubmit.status).toBe(409)
    expect(staleSubmit.body.type).toBe('/problems/consent-version-changed')
    const reopened = await guest.get(`/guest/items/${itemId}`).expect(200)
    expect(reopened.body.consent.choice.contentHash).not.toBe(stale.choice.contentHash)
    const agreed = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({
        answers: { choice: 'agree' },
        consentSeen: {
          choice: {
            version: reopened.body.consent.choice.versionNumber,
            contentHash: reopened.body.consent.choice.contentHash,
          },
        },
      })
      .expect(200)
    expect(agreed.body.submitted).toBe(true)
    const decision = await AppDataSource.getRepository(ConsentDecision).findOne({
      where: { contentHash: reopened.body.consent.choice.contentHash },
      order: { id: 'DESC' },
    })
    expect(decision).not.toBeNull()
    const trial = await agent
      .post(`/api/questionnaires/${slug}/1/test-response`)
      .send({
        answers: { choice: 'agree' },
        consentSeen: {
          choice: {
            version: reopened.body.consent.choice.versionNumber,
            contentHash: reopened.body.consent.choice.contentHash,
          },
        },
      })
      .expect(201)
    expect(
      await AppDataSource.getRepository(ConsentDecision).count({
        where: { workflowResponseId: trial.body.responseId },
      }),
    ).toBe(0)
    expect(
      await AppDataSource.getRepository(ConsentServed).count({
        where: { workflowResponseId: trial.body.responseId },
      }),
    ).toBe(0)
    const servedBefore = await AppDataSource.getRepository(ConsentServed).count({
      where: { workflowResponseId: decision!.workflowResponseId },
    })
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Newer text', scope: 'platform' })
      .expect(200)
    current = operatorPrincipal(approver.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    await guest.get(`/guest/items/${itemId}`).expect(200)
    const servedAfter = await AppDataSource.getRepository(ConsentServed).count({
      where: { workflowResponseId: decision!.workflowResponseId },
    })
    expect(servedAfter).toBe(servedBefore)
    await agent
      .delete(`/api/questionnaires/responses/${decision!.workflowResponseId}?orgSlug=${org.slug}`)
      .expect(409)

    const runner = AppDataSource.createQueryRunner()
    try {
      await runner.connect()
      await expect(new ConsentDocuments1745645100130().down(runner)).rejects.toThrow(/evidence/)
    } finally {
      await runner.release()
    }
  })

  it('pins the served version, the grants, and the staff copy', async () => {
    const key = `pin_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
    await grantRepo.save(
      grantRepo.create({
        orgId: org.id,
        roleKey: 'author_only',
        featureKey: 'consent.author',
        enabled: true,
      }),
    )
    current = testPrincipal({
      userId: author.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: true,
      isProvider: false,
      roleKeys: ['author_only'],
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      canAccessPhi: true,
    })
    await agent
      .post(`/api/consent-documents/${doc.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(403)
    current = testPrincipal({
      userId: author.id,
      orgId: org.id,
      orgSlug: org.slug,
      isAdmin: true,
      isProvider: false,
      roleKeys: [],
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      canAccessPhi: true,
    })
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(403)
    current = operatorPrincipal(author.id, org.id, org.slug)

    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Pin', schema: consentSchema(key, false) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    const assignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: assignment.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const opened = await guest.get(`/guest/items/${itemId}`).expect(200)
    const version = await AppDataSource.getRepository(ConsentDocumentVersion).findOneByOrFail({
      contentHash: opened.body.consent.choice.contentHash,
    })
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Later text', scope: 'platform' })
      .expect(200)
    current = operatorPrincipal(approver.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    await writeConsentDecisions(AppDataSource, {
      schema: consentSchema(key, true),
      responseId: response.id,
      answers: { choice: 'agree' },
      verified: [{ questionId: 'choice', versionId: version.id, contentHash: version.contentHash }],
      ip: null,
      userAgent: null,
    })
    const stored = await AppDataSource.getRepository(ConsentDecision).findOneByOrFail({
      workflowResponseId: response.id,
      questionId: 'choice',
    })
    expect(stored.consentDocumentVersionId).toBe(version.id)
    expect(stored.decision).toBe('agree')

    const rollbackAssignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest2 = request.agent(makeTestApp(() => undefined))
    await guest2
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: rollbackAssignment.body.grantToken })
      .expect(200)
    const packet2 = await guest2.get('/guest/packet').expect(200)
    const rollbackItemId = packet2.body.items[0].id as number
    await guest2.get(`/guest/items/${rollbackItemId}`).expect(200)
    const rollbackResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: rollbackItemId,
    })
    const rollbackRow = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: rollbackAssignment.body.assignmentSlug,
    })
    await expect(
      submitGuestItem(
        AppDataSource,
        rollbackItemId,
        {
          grantId: 0,
          assignmentId: rollbackRow.id,
          ownerOrgId: org.id,
          verifiedAt: new Date(),
          kiosk: false,
        },
        { choice: 'agree' },
        {
          schema: consentSchema(key, false),
          verified: [{ questionId: 'choice', versionId: 2147483647, contentHash: 'nope' }],
          ip: null,
          userAgent: null,
        },
      ),
    ).rejects.toThrow()
    expect(
      (
        await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
          id: rollbackResponse.id,
        })
      ).status,
    ).toBe('in_progress')

    current = operatorPrincipal(author.id, org.id, org.slug)
    current = { ...current, canAccessPhi: false }
    await agent
      .get(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/copy`,
      )
      .expect(403)
    const other = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Other ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    await grantRepo.save(
      grantRepo.create({
        orgId: other.id,
        roleKey: 'platform_admin',
        featureKey: 'intake.consent',
        enabled: true,
      }),
    )
    await grantRepo.save(
      grantRepo.create({
        orgId: other.id,
        roleKey: 'platform_admin',
        featureKey: 'consent.withdraw',
        enabled: true,
      }),
    )
    current = operatorPrincipal(author.id, other.id, other.slug)
    await agent
      .get(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/copy`,
      )
      .expect(404)
    await agent
      .post(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/withdrawals`,
      )
      .send({ questionId: 'choice' })
      .expect(404)
    current = operatorPrincipal(author.id, org.id, org.slug)
    const required = await agent
      .post(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/withdrawals`,
      )
      .send({ questionId: 'choice' })
    expect(required.status).toBe(409)
  })
})
