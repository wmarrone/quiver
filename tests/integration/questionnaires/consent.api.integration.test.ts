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
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  canonicalConsentText,
  generateSlug,
  roleKeysForUser,
} from '@quiver/types'

const PRACTICE_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import {
  CONSENT_PURGE_DB_USER,
  consentPurgeTestAllowed,
} from '../../../apps/api/src/services/consent/consentPurgeUser'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { ConsentDecision } from '../../../apps/api/src/entities/ConsentDecision'
import { ConsentDocumentVersion } from '../../../apps/api/src/entities/ConsentDocumentVersion'
import { ConsentServed } from '../../../apps/api/src/entities/ConsentServed'
import { WorkflowAccessGrant } from '../../../apps/api/src/entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../../apps/api/src/entities/WorkflowResponse'
import { ConsentDocuments1745645100134 } from '../../../apps/api/src/migrations/1745645100134-ConsentDocuments'
import {
  effectiveConsentChoice,
  writeConsentDecisions,
} from '../../../apps/api/src/services/consent/consentResponseService'
import { removeAssignmentItem } from '../../../apps/api/src/services/workflows/workflowAssignmentService'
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
    const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
    await grantRepo.save(
      grantRepo.create({
        orgId: org.id,
        roleKey: 'platform_admin',
        featureKey: 'guest-workflow-access',
        enabled: true,
      }),
    )
    current = operatorPrincipal(author.id, org.id, org.slug)
    agent = request.agent(makeTestApp(() => current))
  })

  async function publishConsent(documentKey: string, consentType: string) {
    current = operatorPrincipal(author.id, org.id, org.slug)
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
    const published = await agent
      .post(`/api/consent-documents/${created.body.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    return { slug: created.body.slug as string, version: published.body.versionNumber as number }
  }

  it('publishes directly without an approval step and pins normalized text', async () => {
    const key = `npp_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    expect(doc.version).toBe(1)

    // The retired approval endpoint no longer exists.
    await agent
      .post(`/api/consent-documents/${doc.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(404)

    const versionRow = await AppDataSource.getRepository(ConsentDocumentVersion).findOneByOrFail({
      documentKey: key,
      versionNumber: 1,
    })
    expect(versionRow.approvalId).toBeNull()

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

  it('stores an optional decline and omits a blank optional consent', async () => {
    const key = `opt_${generateSlug().slice(0, 8)}`
    await publishConsent(key, 'informational')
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
  })

  it('enforces admin/operator scope on consent documents (own-org admin allowed, cross-org and non-admin denied)', async () => {
    const key = `acl_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')

    const practice = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Practice ${generateSlug()}`,
        type: PRACTICE_ORG_TYPE_CODE,
        isHipaaCe: true,
        deactivatedAt: null,
      }),
    )
    const practiceAdmin = await AppDataSource.getRepository(User).save(
      Object.assign(new User(), {
        email: `p-admin-${generateSlug()}@ex.com`,
        firstName: 'P',
        lastName: 'Admin',
        orgId: practice.id,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        deactivatedAt: null,
      }),
    )

    // Non-admin user is denied on both list and writes.
    current = testPrincipal({
      userId: practiceAdmin.id,
      orgId: practice.id,
      orgSlug: practice.slug,
      isAdmin: false,
      isProvider: false,
      roleKeys: roleKeysForUser(PRACTICE_ORG_TYPE_CODE, false, false, false),
      orgType: PRACTICE_ORG_TYPE_CODE,
      homeOrgType: PRACTICE_ORG_TYPE_CODE,
      homeIsAdmin: false,
      canAccessPhi: false,
    })
    await agent.get('/api/consent-documents').expect(403)
    await agent
      .post('/api/consent-documents')
      .send({
        documentKey: key,
        consentType: 'informational',
        title: 'Blocked',
        summary: 'Short',
        body: 'Full text',
      })
      .expect(403)

    // Practice org admin cannot read or mutate platform-scoped documents.
    current = testPrincipal({
      userId: practiceAdmin.id,
      orgId: practice.id,
      orgSlug: practice.slug,
      isAdmin: true,
      isProvider: false,
      roleKeys: roleKeysForUser(PRACTICE_ORG_TYPE_CODE, false, true, false),
      orgType: PRACTICE_ORG_TYPE_CODE,
      homeOrgType: PRACTICE_ORG_TYPE_CODE,
      homeIsAdmin: true,
      canAccessPhi: false,
    })
    await agent.get(`/api/consent-documents/${doc.slug}`).expect(403)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Full text', scope: 'platform' })
      .expect(403)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(403)

    // Practice org admin CAN create, edit, and publish their own org's override.
    const ownDoc = await agent
      .post('/api/consent-documents')
      .send({
        documentKey: key,
        consentType: 'informational',
        title: 'Clinic Notice',
        summary: 'Clinic summary',
        body: 'Clinic full text',
      })
      .expect(201)
    await agent
      .put(`/api/consent-documents/${ownDoc.body.slug}`)
      .send({ title: 'Clinic Notice v2', summary: 'Clinic summary', body: 'Updated clinic text' })
      .expect(200)
    const ownPublished = await agent
      .post(`/api/consent-documents/${ownDoc.body.slug}/publish`)
      .send({})
      .expect(201)
    expect(ownPublished.body.versionNumber).toBe(1)

    // Cross-org / stakeholder admin acting into the practice is denied writes (BH276R-1).
    const otherPractice = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Other Practice ${generateSlug()}`,
        type: PRACTICE_ORG_TYPE_CODE,
        isHipaaCe: true,
        deactivatedAt: null,
      }),
    )
    current = testPrincipal({
      userId: practiceAdmin.id,
      orgId: otherPractice.id,
      orgSlug: otherPractice.slug,
      effectiveOrgId: practice.id,
      effectiveOrgSlug: practice.slug,
      isAdmin: true,
      isProvider: false,
      roleKeys: roleKeysForUser(PRACTICE_ORG_TYPE_CODE, false, true, false),
      orgType: PRACTICE_ORG_TYPE_CODE,
      homeOrgType: PRACTICE_ORG_TYPE_CODE,
      homeIsAdmin: true,
      canAccessPhi: false,
    })
    await agent
      .put(`/api/consent-documents/${ownDoc.body.slug}`)
      .send({ title: 'Cross-org edit', summary: 'Nope', body: 'Nope' })
      .expect(403)
    await agent.post(`/api/consent-documents/${ownDoc.body.slug}/publish`).send({}).expect(403)

    // Stakeholder entry into own org is also denied writes.
    current = {
      ...testPrincipal({
        userId: practiceAdmin.id,
        orgId: practice.id,
        orgSlug: practice.slug,
        isAdmin: true,
        isProvider: false,
        roleKeys: roleKeysForUser(PRACTICE_ORG_TYPE_CODE, false, true, false),
        orgType: PRACTICE_ORG_TYPE_CODE,
        homeOrgType: PRACTICE_ORG_TYPE_CODE,
        homeIsAdmin: true,
        canAccessPhi: false,
      }),
      stakeholderEntry: true,
    }
    await agent.post(`/api/consent-documents/${ownDoc.body.slug}/publish`).send({}).expect(403)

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
      await expect(new ConsentDocuments1745645100134().down(runner)).rejects.toThrow(/evidence/)
    } finally {
      await runner.release()
    }
  })

  it('pins the served version, guards consent-records with guest-workflow-access + PHI + org scope, and rolls back on failure', async () => {
    const key = `pin_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')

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
        null,
      ),
    ).rejects.toThrow()
    expect(
      (
        await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
          id: rollbackResponse.id,
        })
      ).status,
    ).toBe('in_progress')

    // Missing PHI access -> 403 on copy & withdraw.
    current = { ...operatorPrincipal(author.id, org.id, org.slug), canAccessPhi: false }
    await agent
      .get(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/copy`,
      )
      .expect(403)
    await agent
      .post(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/withdrawals`,
      )
      .send({ questionId: 'choice' })
      .expect(403)

    // Missing guest-workflow-access -> 403 on copy & withdraw.
    const noFeatureOrg = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `NoFeature ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    current = operatorPrincipal(author.id, noFeatureOrg.id, noFeatureOrg.slug)
    await agent
      .get(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/copy`,
      )
      .expect(403)
    await agent
      .post(
        `/api/consent-records/assignments/${assignment.body.assignmentSlug}/items/${itemId}/withdrawals`,
      )
      .send({ questionId: 'choice' })
      .expect(403)

    // Different org with guest-workflow-access + PHI -> 404 (owner-org scoping).
    const other = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Other ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
    await grantRepo.save(
      grantRepo.create({
        orgId: other.id,
        roleKey: 'platform_admin',
        featureKey: 'guest-workflow-access',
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

  it('writes no response and no served row when a completed packet is opened', async () => {
    const key = `done_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'informational')
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Closed', schema: consentSchema(key, true) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)

    const unopened = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: unopened.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: packet.body.assignmentSlug as string,
    })
    assignment.status = 'completed'
    assignment.completedAt = new Date()
    await AppDataSource.getRepository(WorkflowAssignment).save(assignment)

    const reread = await guest.get(`/guest/items/${itemId}`).expect(200)
    expect(reread.body.consent.choice.title).toBe('Notice')
    expect(
      await AppDataSource.getRepository(WorkflowResponse).count({
        where: { workflowAssignmentItemId: itemId },
      }),
    ).toBe(0)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      id: itemId,
    })
    expect(item.status).toBe('pending')

    const started = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest2 = request.agent(makeTestApp(() => undefined))
    await guest2
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: started.body.grantToken })
      .expect(200)
    const packet2 = await guest2.get('/guest/packet').expect(200)
    const openItemId = packet2.body.items[0].id as number
    await guest2.get(`/guest/items/${openItemId}`).expect(200)
    const openResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: openItemId,
    })
    const servedBefore = await AppDataSource.getRepository(ConsentServed).count({
      where: { workflowResponseId: openResponse.id },
    })
    const openAssignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: packet2.body.assignmentSlug as string,
    })
    openAssignment.status = 'completed'
    openAssignment.completedAt = new Date()
    await AppDataSource.getRepository(WorkflowAssignment).save(openAssignment)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'After close', scope: 'platform' })
      .expect(200)
    await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)

    await guest2.get(`/guest/items/${openItemId}`).expect(200)
    expect(
      await AppDataSource.getRepository(ConsentServed).count({
        where: { workflowResponseId: openResponse.id },
      }),
    ).toBe(servedBefore)
    expect(
      await AppDataSource.getRepository(WorkflowResponse).count({
        where: { workflowAssignmentItemId: openItemId },
      }),
    ).toBe(1)
  })

  it('audits a staff copy and an optional withdrawal, and keeps the response', async () => {
    const key = `copy_${generateSlug().slice(0, 8)}`
    const doc = await publishConsent(key, 'marketing')
    const listed = await agent.get('/api/consent-documents').expect(200)
    const published = (
      listed.body.items as { documentKey: string; draftState: string; publishedVersion: number }[]
    ).find((item) => item.documentKey === key)
    expect(published).toMatchObject({ draftState: 'published', publishedVersion: 1 })

    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Copy', schema: consentSchema(key, false) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    const created = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: created.body.grantToken })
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
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers: { choice: 'agree' }, consentSeen: seen })
      .expect(200)
    const guestCopy = await guest.get(`/guest/items/${itemId}/consent-copy`).expect(200)
    expect(guestCopy.text).toContain('Decision: I agree')
    const itemResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    const decision = await AppDataSource.getRepository(ConsentDecision).findOneByOrFail({
      workflowResponseId: itemResponse.id,
      questionId: 'choice',
    })
    const guestAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'CONSENT_COPY_READ', resourceId: decision.workflowResponseId },
      order: { id: 'DESC' },
    })
    expect(guestAudit?.details).toMatchObject({
      versionIds: [decision.consentDocumentVersionId],
    })
    expect(JSON.stringify(guestAudit?.details)).not.toContain('Full text')

    const outside = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const outsideAssignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail(
      { slug: outside.body.assignmentSlug as string },
    )
    const outsideItem = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      workflowAssignmentId: outsideAssignment.id,
    })
    await guest.get(`/guest/items/${outsideItem.id}/consent-copy`).expect(404)

    const staffCopy = await agent
      .get(`/api/consent-records/assignments/${created.body.assignmentSlug}/items/${itemId}/copy`)
      .expect(200)
    expect(staffCopy.text).toContain('Decision: I agree')
    const withdrawn = await agent
      .post(
        `/api/consent-records/assignments/${created.body.assignmentSlug}/items/${itemId}/withdrawals`,
      )
      .send({ questionId: 'choice' })
      .expect(201)
    expect(withdrawn.body.recorded).toBe(true)
    const withdrawAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'CONSENT_WITHDRAWN', resourceId: decision.id },
      order: { id: 'DESC' },
    })
    expect(withdrawAudit?.details).toMatchObject({
      decisionId: decision.id,
      versionId: decision.consentDocumentVersionId,
    })
    expect(withdrawAudit?.details).not.toHaveProperty('decision')

    await expect(
      AppDataSource.query('DELETE FROM workflow_response WHERE id = ?', [
        decision.workflowResponseId,
      ]),
    ).rejects.toThrow()
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: created.body.assignmentSlug as string,
    })
    assignment.status = 'draft'
    await AppDataSource.getRepository(WorkflowAssignment).save(assignment)
    await expect(removeAssignmentItem(AppDataSource, assignment, itemId)).rejects.toThrow(
      /submitted response/,
    )

    const mismatched = await agent.post('/api/consent-documents').send({
      documentKey: key,
      consentType: 'photo_video',
      title: 'Notice',
      summary: 'Short',
      body: 'Full text',
    })
    expect(mismatched.status).toBe(409)

    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .put(`/api/consent-documents/${doc.slug}`)
      .send({ title: 'Notice', summary: 'Short', body: 'Changed', scope: 'platform' })
      .expect(200)
    const changed = await agent.get('/api/consent-documents').expect(200)
    expect(
      (changed.body.items as { documentKey: string; draftState: string }[]).find(
        (item) => item.documentKey === key,
      )?.draftState,
    ).toBe('unpublished_changes')
    const republished = await agent
      .post(`/api/consent-documents/${doc.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    expect(republished.body.versionNumber).toBe(2)
    const afterPublish = await agent.get('/api/consent-documents').expect(200)
    expect(
      (afterPublish.body.items as { documentKey: string; draftState: string }[]).find(
        (item) => item.documentKey === key,
      )?.draftState,
    ).toBe('published')
  })

  it('refuses a kiosk download, a closed grant, and a test marketing agree', async () => {
    const key = `kiosk_${generateSlug().slice(0, 8)}`
    await publishConsent(key, 'marketing')
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Kiosk', schema: consentSchema(key, false) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    const created = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: created.body.assignmentSlug as string,
    })
    const grant = await AppDataSource.getRepository(WorkflowAccessGrant).findOneByOrFail({
      workflowAssignmentId: assignment.id,
    })
    grant.grantType = 'kiosk'
    await AppDataSource.getRepository(WorkflowAccessGrant).save(grant)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: created.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const opened = await guest.get(`/guest/items/${itemId}`).expect(200)
    const submitted = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({
        answers: { choice: 'agree' },
        consentSeen: {
          choice: {
            version: opened.body.consent.choice.versionNumber,
            contentHash: opened.body.consent.choice.contentHash,
          },
        },
      })
      .expect(200)
    expect(submitted.body.consentCopy).toContain('Decision: I agree')
    // Packet completion clears the kiosk session, so a later copy read is unauthenticated.
    await guest.get(`/guest/items/${itemId}/consent-copy`).expect(401)

    expect(await effectiveConsentChoice(AppDataSource, org.id, 2147483646, 'marketing')).toBe(
      'opted_out',
    )
    const run = await AppDataSource.getRepository(CdrIngestionRun).save(
      Object.assign(new CdrIngestionRun(), {
        orgId: org.id,
        slug: generateSlug(),
        importMechanism: 2,
        sourceRef: 'consent',
        startedAt: new Date('2026-11-01T00:00:00.000Z'),
        status: 'succeeded',
      }),
    )
    const capture = await AppDataSource.getRepository(CdrSourceCapture).save(
      Object.assign(new CdrSourceCapture(), {
        orgId: org.id,
        slug: generateSlug(),
        firstRunId: run.id,
        lastRunId: run.id,
        ehrSystem: 1,
        ehrRecordKind: 'patient',
        ehrRecordId: generateSlug(),
        payloadHash: 'c'.repeat(64),
        hashVersion: 1,
        rawPayload: {},
        firstSeenAt: new Date('2026-11-01T00:00:00.000Z'),
        lastSeenAt: new Date('2026-11-01T00:00:00.000Z'),
      }),
    )
    const patient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: capture.id,
        givenName: 'Ada',
        familyName: 'Consent',
        deactivatedAt: null,
      }),
    )
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    assignment.subjectPatientId = patient.id
    await AppDataSource.getRepository(WorkflowAssignment).save(assignment)
    expect(await effectiveConsentChoice(AppDataSource, org.id, patient.id, 'marketing')).toBe(
      'opted_out',
    )
    response.isTest = false
    await AppDataSource.getRepository(WorkflowResponse).save(response)
    expect(await effectiveConsentChoice(AppDataSource, org.id, patient.id, 'marketing')).toBe(
      'opted_in',
    )
    await agent
      .post(
        `/api/consent-records/assignments/${created.body.assignmentSlug}/items/${itemId}/withdrawals`,
      )
      .send({ questionId: 'choice' })
      .expect(201)
    expect(await effectiveConsentChoice(AppDataSource, org.id, patient.id, 'marketing')).toBe(
      'opted_out',
    )

    const declinedAssignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const declinedGuest = request.agent(makeTestApp(() => undefined))
    await declinedGuest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: declinedAssignment.body.grantToken })
      .expect(200)
    const declinedPacket = await declinedGuest.get('/guest/packet').expect(200)
    const declinedItemId = declinedPacket.body.items[0].id as number
    const declinedOpen = await declinedGuest.get(`/guest/items/${declinedItemId}`).expect(200)
    await declinedGuest
      .post(`/guest/items/${declinedItemId}/submit`)
      .send({
        answers: { choice: 'decline' },
        consentSeen: {
          choice: {
            version: declinedOpen.body.consent.choice.versionNumber,
            contentHash: declinedOpen.body.consent.choice.contentHash,
          },
        },
      })
      .expect(200)
    const declinedPatient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: capture.id,
        givenName: 'Bea',
        familyName: 'Consent',
        deactivatedAt: null,
      }),
    )
    const declinedResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: declinedItemId,
    })
    declinedResponse.isTest = false
    await AppDataSource.getRepository(WorkflowResponse).save(declinedResponse)
    const declinedRow = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: declinedAssignment.body.assignmentSlug as string,
    })
    declinedRow.subjectPatientId = declinedPatient.id
    await AppDataSource.getRepository(WorkflowAssignment).save(declinedRow)
    expect(
      await effectiveConsentChoice(AppDataSource, org.id, declinedPatient.id, 'marketing'),
    ).toBe('opted_out')

    // Disabling guest-workflow-access blocks guest claims without needing a separate consent key.
    const feature = await AppDataSource.getRepository(OrgFeatureGrant).findOneByOrFail({
      orgId: org.id,
      roleKey: 'platform_admin',
      featureKey: 'guest-workflow-access',
    })
    feature.enabled = false
    await AppDataSource.getRepository(OrgFeatureGrant).save(feature)
    try {
      const blocked = await agent
        .post('/api/questionnaires/test-assignment')
        .send({ definitionSlug: slug })
        .expect(201)
      const blockedGuest = request.agent(makeTestApp(() => undefined))
      await blockedGuest
        .post('/guest/claim')
        .set('X-Forwarded-For', nextClaimForwardedFor())
        .send({ token: blocked.body.grantToken })
        .expect(400)
    } finally {
      feature.enabled = true
      await AppDataSource.getRepository(OrgFeatureGrant).save(feature)
    }
  })
})
