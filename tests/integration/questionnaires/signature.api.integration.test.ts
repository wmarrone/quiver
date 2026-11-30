import { createRequire } from 'node:module'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'
import {
  PLATFORM_ORG_TYPE_CODE,
  generateSlug,
  roleKeysForUser,
  signatureAgeReferenceDate,
  signatureAnswersCanonical,
  signerHashCanonical,
} from '@quiver/types'
import { createHash } from 'node:crypto'
import {
  assertSignatureCatalogPublishable,
  deviceClass,
  hashesMatch,
  signatureQuestions,
  verificationSnapshot,
} from '../../../apps/api/src/services/signature/attestationService'

const requireFromApi = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const cookieParser = requireFromApi('cookie-parser')
const express = requireFromApi('express')
const session = requireFromApi('express-session')
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { QuestionnaireAttestation } from '../../../apps/api/src/entities/QuestionnaireAttestation'
import { AttestationReview } from '../../../apps/api/src/entities/AttestationReview'
import { WorkflowAccessGrant } from '../../../apps/api/src/entities/WorkflowAccessGrant'
import { User } from '../../../apps/api/src/entities/User'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../../apps/api/src/entities/WorkflowDefinition'
import { WorkflowResponse } from '../../../apps/api/src/entities/WorkflowResponse'
import { QuestionnaireAttestation1745645100143 } from '../../../apps/api/src/migrations/1745645100143-QuestionnaireAttestation'
import {
  CONSENT_PURGE_DB_USER,
  consentPurgeTestAllowed,
} from '../../../apps/api/src/services/consent/consentPurgeUser'
import {
  createKioskGrant,
  createMagicLinkGrant,
} from '../../../apps/api/src/services/guest/workflowGrantService'
import {
  addAssignmentItem,
  createAssignment,
  removeAssignmentItem,
} from '../../../apps/api/src/services/workflows/workflowAssignmentService'
import { createAuditContextMiddleware } from '../../../apps/api/src/middleware/auditContext'
import { createOrgContextMiddleware } from '../../../apps/api/src/middleware/orgContext'
import { createAttestationReviewsRouter } from '../../../apps/api/src/routes/attestationReviews'
import { createConsentDocumentsRouter } from '../../../apps/api/src/routes/consent'
import { createGuestRouter } from '../../../apps/api/src/routes/guest'
import { createQuestionnairesRouter } from '../../../apps/api/src/routes/questionnaires'
import { createTypeOrmSessionStore } from '../../../apps/api/src/session/typeOrmSessionStore'
import { getGuestSessionCookieName } from '../../../apps/api/src/config/env'
import { sessionCookieConfig } from '../../../apps/api/src/app'
import type { Principal } from '../../../apps/api/src/types/principal'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { describeDb } from '../setup'

let nextClaimOctet = 80
function nextClaimForwardedFor(): string {
  nextClaimOctet += 1
  return `198.51.100.${nextClaimOctet}`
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
  app.use('/api/attestation-reviews', createAttestationReviewsRouter(AppDataSource))
  app.use('/guest', guestSession, createGuestRouter(AppDataSource))
  return app
}

function signatureSchema(keys: string[]) {
  return {
    schemaVersion: 1,
    sections: [{ id: 'main', title: 'Main', order: 0 }],
    questions: [
      {
        id: 'legal_name',
        type: 'free_text',
        prompt: 'Name',
        required: true,
        sectionId: 'main',
        order: 0,
      },
      {
        id: 'sign',
        type: 'signature',
        prompt: 'Sign',
        required: true,
        sectionId: 'main',
        order: 1,
        namePath: 'legal_name',
        documentKeys: keys,
      },
    ],
  }
}

describeDb('questionnaire signature', () => {
  let org: Org
  let author: User
  let approver: User
  let current: Principal
  let agent: ReturnType<typeof request.agent>

  beforeEach(() => {
    vi.stubEnv('QUIVER_ENV', 'test')
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
  })
  afterEach(() => vi.unstubAllEnvs())

  beforeAll(async () => {
    org = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Signature ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    author = await AppDataSource.getRepository(User).save(
      Object.assign(new User(), {
        email: `sig-a-${generateSlug()}@ex.com`,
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
        email: `sig-b-${generateSlug()}@ex.com`,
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
      'intake.signature',
      'consent.author',
      'consent.approve',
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
        title: 'Notice',
        summary: 'Short',
        body: 'Full text',
        scope: 'platform',
      })
      .expect(201)
    current = operatorPrincipal(approver.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${created.body.slug}/approvals`)
      .send({ scope: 'platform' })
      .expect(201)
    current = operatorPrincipal(author.id, org.id, org.slug)
    await agent
      .post(`/api/consent-documents/${created.body.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
  }

  async function publishForm(keys: string[]) {
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Sign', isPhi: true, schema: signatureSchema(keys) })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    return slug
  }

  async function claimItem(definitionSlug: string) {
    const assignment = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug })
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
    return { guest, itemId, item, assignment }
  }

  it('refuses a signature on a non-PHI form and records a typed-name attestation', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const refused = await agent.post('/api/questionnaires').send({
      slug: generateSlug(),
      title: 'Open',
      isPhi: false,
      schema: signatureSchema([treatment]),
    })
    expect(refused.status).toBe(409)
    expect(refused.body.detail ?? refused.body.title).not.toContain('Ada')

    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Sign', isPhi: true, schema: signatureSchema([treatment]) })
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
    const item = await guest.get(`/guest/items/${itemId}`).expect(200)
    const doc = item.body.signaturePresentations.sign[treatment]
    const answers = {
      legal_name: 'Ada Lovelace',
      sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
    }
    const seen = { [treatment]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const blank = await guest.post(`/guest/items/${itemId}/attest`).send({
      answers: { legal_name: 'Ada Lovelace', sign: { typedName: '', accepted: true, proxy: null } },
      signatureSeen: seen,
    })
    expect(blank.status).toBe(422)
    expect(JSON.stringify(blank.body)).not.toContain('Ada Lovelace')

    await guest
      .post(`/guest/items/${itemId}/attest`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    const changed = await guest.post(`/guest/items/${itemId}/submit`).send({
      answers: { ...answers, legal_name: 'Ada King' },
      signatureSeen: seen,
    })
    expect(changed.status).toBe(409)
    expect(changed.body.detail ?? changed.body.title).toBe('re-sign required')

    await guest
      .post(`/guest/items/${itemId}/attest`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    const submitted = await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    expect(submitted.body.submitted).toBe(true)
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    expect(response.answers).toMatchObject({
      legal_name: 'Ada Lovelace',
      sign: { accepted: true },
    })
    expect((response.answers as { sign: Record<string, unknown> }).sign).toEqual({ accepted: true })
    const attestation = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail(
      {
        workflowResponseId: response.id,
        kind: 'signature',
      },
    )
    expect(attestation.typedName).toBe('Ada Lovelace')
    expect(attestation.nameEdited).toBe(false)
    expect(attestation.verificationMethod).toBe('test')
    const unknown = await AppDataSource.getRepository(AttestationReview).findOneByOrFail({
      workflowResponseId: response.id,
      reason: 'age_unknown',
    })
    expect(unknown.status).toBe('open')
    const rows = await AppDataSource.getRepository(QuestionnaireAttestation).find({
      where: { workflowResponseId: response.id, kind: 'signature' },
    })
    expect(rows.length).toBe(1)
  })

  it('keeps ROI off a caregiver signature and writes a review row', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    const roi = `roi_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    await publishConsent(roi, 'roi_hipaa')
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({
        slug,
        title: 'Proxy',
        isPhi: true,
        schema: signatureSchema([treatment, roi]),
      })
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
    const item = await guest.get(`/guest/items/${itemId}`).expect(200)
    const seen = {
      [treatment]: {
        version: item.body.signaturePresentations.sign[treatment].versionNumber,
        contentHash: item.body.signaturePresentations.sign[treatment].contentHash,
      },
      [roi]: {
        version: item.body.signaturePresentations.sign[roi].versionNumber,
        contentHash: item.body.signaturePresentations.sign[roi].contentHash,
      },
    }
    const answers = {
      legal_name: 'Patient',
      sign: {
        typedName: 'Care Giver',
        accepted: true,
        proxy: { relationship: 'caregiver', authority: null, authorityDescription: '' },
      },
    }
    await guest
      .post(`/guest/items/${itemId}/attest`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    await guest
      .post(`/guest/items/${itemId}/submit`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: itemId,
    })
    const attestation = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail(
      {
        workflowResponseId: response.id,
        kind: 'signature',
      },
    )
    const keys = attestation.consentVersions.map((entry) => entry.documentKey)
    expect(keys).toContain(treatment)
    expect(keys).not.toContain(roi)
    const review = await AppDataSource.getRepository(AttestationReview).findOneByOrFail({
      workflowResponseId: response.id,
      reason: 'obtain_at_visit',
      documentKey: roi,
    })
    expect(review.status).toBe('open')
    const authority = await AppDataSource.getRepository(AttestationReview).findOneByOrFail({
      workflowResponseId: response.id,
      reason: 'verify_authority',
    })
    expect(authority.status).toBe('open')
    expect(JSON.stringify(response.answers)).not.toContain('Care Giver')
    const financial = `fin_${generateSlug().slice(0, 8)}`
    await publishConsent(financial, 'financial_agreement')
    const poaSlug = await publishForm([financial])
    const poa = await claimItem(poaSlug)
    const poaDoc = poa.item.body.signaturePresentations.sign[financial]
    const poaAnswers = {
      legal_name: 'Patient',
      sign: {
        typedName: 'Pat Proxy',
        accepted: true,
        proxy: {
          relationship: 'caregiver',
          authority: 'healthcare_poa',
          authorityDescription: 'POA dated last year',
        },
      },
    }
    const poaSeen = {
      [financial]: { version: poaDoc.versionNumber, contentHash: poaDoc.contentHash },
    }
    await poa.guest
      .post(`/guest/items/${poa.itemId}/attest`)
      .send({ answers: poaAnswers, signatureSeen: poaSeen })
      .expect(200)
    const revisedDescription = {
      ...poaAnswers,
      legal_name: 'Patient Two',
      sign: {
        ...poaAnswers.sign,
        proxy: { ...poaAnswers.sign.proxy, authorityDescription: 'POA dated this year' },
      },
    }
    await poa.guest
      .post(`/guest/items/${poa.itemId}/attest`)
      .send({ answers: revisedDescription, signatureSeen: poaSeen })
      .expect(200)
    await poa.guest
      .post(`/guest/items/${poa.itemId}/submit`)
      .send({ answers: revisedDescription, signatureSeen: poaSeen })
      .expect(200)
    const poaResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: poa.itemId,
    })
    const poaRows = await AppDataSource.getRepository(QuestionnaireAttestation).find({
      where: { workflowResponseId: poaResponse.id, kind: 'signature' },
      order: { id: 'ASC' },
    })
    expect(poaRows).toHaveLength(2)
    const poaRow = poaRows[1]
    expect(poaRow).toBeDefined()
    expect(poaRow?.consentVersions.map((entry) => entry.documentKey)).toContain(financial)
    expect(poaRow?.proxyAuthorityDescription).toBe('POA dated this year')
    expect(JSON.stringify(poaResponse.answers)).not.toContain('POA dated last year')
    const read = await agent
      .get(`/api/questionnaires/responses/${poaResponse.id}`)
      .query({ orgSlug: org.slug })
      .expect(200)
    const shown = read.body.signature.attestations as {
      mismatch: boolean
      authorityDescription: string
    }[]
    expect(shown).toHaveLength(2)
    expect(shown.every((row) => row.mismatch === false)).toBe(true)
  })

  it('writes a visit review when every signature document is excluded', async () => {
    const roi = `roi_${generateSlug().slice(0, 8)}`
    await publishConsent(roi, 'roi_hipaa')
    const slug = await publishForm([roi])
    const opened = await claimItem(slug)
    const doc = opened.item.body.signaturePresentations.sign[roi]
    const seen = { [roi]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const answers = {
      legal_name: 'Patient',
      sign: {
        typedName: 'Care Giver',
        accepted: true,
        proxy: { relationship: 'caregiver', authority: null, authorityDescription: '' },
      },
    }
    await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    await opened.guest
      .post(`/guest/items/${opened.itemId}/submit`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: opened.itemId,
    })
    const attestations = await AppDataSource.getRepository(QuestionnaireAttestation).find({
      where: { workflowResponseId: response.id, kind: 'signature' },
    })
    expect(attestations).toHaveLength(0)
    const review = await AppDataSource.getRepository(AttestationReview).findOneByOrFail({
      workflowResponseId: response.id,
      reason: 'obtain_at_visit',
      documentKey: roi,
    })
    expect(review.status).toBe('open')
    expect(JSON.stringify(response.answers)).not.toContain('Care Giver')
  })

  it('does not store a typed name when submit validation fails', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const slug = await publishForm([treatment])
    const opened = await claimItem(slug)
    const doc = opened.item.body.signaturePresentations.sign[treatment]
    const seen = { [treatment]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const answers = {
      sign: {
        typedName: 'Secret Name',
        accepted: true,
        proxy: null,
      },
    }
    await opened.guest.put(`/guest/items/${opened.itemId}/response`).send({ answers }).expect(200)
    const drafted = await opened.guest.get(`/guest/items/${opened.itemId}`).expect(200)
    expect(JSON.stringify(drafted.body.answers)).not.toContain('Secret Name')
    expect(drafted.body.answers.sign).toEqual({ accepted: true })
    const failed = await opened.guest
      .post(`/guest/items/${opened.itemId}/submit`)
      .send({ answers, signatureSeen: seen })
    expect(failed.status).toBe(422)
    const after = await opened.guest.get(`/guest/items/${opened.itemId}`).expect(200)
    expect(JSON.stringify(after.body.answers)).not.toContain('Secret Name')
  })

  it('requires a proxy for a minor, stores the age date, and flags a missing date of birth', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const slug = await publishForm([treatment])
    const opened = await claimItem(slug)
    const doc = opened.item.body.signaturePresentations.sign[treatment]
    const seen = { [treatment]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const self = {
      legal_name: 'Young Patient',
      sign: { typedName: 'Young Patient', accepted: true, proxy: null },
    }
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: opened.assignment.body.assignmentSlug,
    })
    const run = await AppDataSource.getRepository(CdrIngestionRun).save(
      Object.assign(new CdrIngestionRun(), {
        orgId: org.id,
        slug: generateSlug(),
        importMechanism: 2,
        sourceRef: 'signature',
        startedAt: new Date('2026-01-01T00:00:00.000Z'),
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
        payloadHash: 'd'.repeat(64),
        hashVersion: 1,
        rawPayload: {},
        firstSeenAt: new Date('2026-01-01T00:00:00.000Z'),
        lastSeenAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    )
    const minor = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: capture.id,
        givenName: 'Young',
        familyName: 'Patient',
        dateOfBirth: '2016-01-01',
        deactivatedAt: null,
      }),
    )
    assignment.subjectPatientId = minor.id
    await AppDataSource.getRepository(WorkflowAssignment).save(assignment)
    const blocked = await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .send({ answers: self, signatureSeen: seen })
    expect(blocked.status).toBe(422)
    expect(JSON.stringify(blocked.body)).not.toContain('Young Patient')
    const guardian = {
      legal_name: 'Young Patient',
      sign: {
        typedName: 'Parent Person',
        accepted: true,
        proxy: { relationship: 'parent_guardian', authority: null, authorityDescription: '' },
      },
    }
    await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .send({ answers: guardian, signatureSeen: seen })
      .expect(200)
    const row = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      questionId: 'sign',
      typedName: 'Parent Person',
    })
    expect(row.ageReferenceDate).toBe(signatureAgeReferenceDate(new Date()))
    expect(row.nameEdited).toBe(true)

    const adultSlug = await publishForm([treatment])
    const adultOpen = await claimItem(adultSlug)
    const adultAssignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: adultOpen.assignment.body.assignmentSlug,
    })
    const adult = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: capture.id,
        givenName: 'Adult',
        familyName: 'Patient',
        dateOfBirth: '1980-06-01',
        deactivatedAt: null,
      }),
    )
    adultAssignment.subjectPatientId = adult.id
    await AppDataSource.getRepository(WorkflowAssignment).save(adultAssignment)
    const adultDoc = adultOpen.item.body.signaturePresentations.sign[treatment]
    await adultOpen.guest
      .post(`/guest/items/${adultOpen.itemId}/attest`)
      .send({
        answers: {
          legal_name: 'Adult Patient',
          sign: { typedName: 'Adult Patient', accepted: true, proxy: null },
        },
        signatureSeen: {
          [treatment]: { version: adultDoc.versionNumber, contentHash: adultDoc.contentHash },
        },
      })
      .expect(200)
  })

  it('writes an acknowledgment for a verified guest and unverified for a guest who has not finished', async () => {
    const ackKey = `ack_${generateSlug().slice(0, 8)}`
    await publishConsent(ackKey, 'informational')
    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({
        slug,
        title: 'Ack',
        isPhi: false,
        schema: {
          schemaVersion: 1,
          sections: [{ id: 'main', title: 'Main', order: 0 }],
          questions: [
            {
              id: 'choice',
              type: 'consent',
              prompt: 'Notice',
              documentKey: ackKey,
              required: false,
              sectionId: 'main',
              order: 0,
            },
          ],
        },
      })
      .expect(201)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)
    const verified = await claimItem(slug)
    const seen = {
      choice: {
        version: verified.item.body.consent.choice.versionNumber,
        contentHash: verified.item.body.consent.choice.contentHash,
      },
    }
    await verified.guest
      .post(`/guest/items/${verified.itemId}/submit`)
      .send({ answers: { choice: 'agree' }, consentSeen: seen })
      .expect(200)
    const verifiedResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: verified.itemId,
    })
    const ack = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      workflowResponseId: verifiedResponse.id,
      kind: 'ack',
    })
    expect(ack.typedName).toBeNull()
    expect(ack.statementVersion).toBe('1')
    expect(ack.deviceClass).toMatch(/^remote\//)
    expect(ack.verificationMethod).toBe('test')
    expect(ack.guestGrantId).toBeGreaterThan(0)
    const canonical = signerHashCanonical({
      ageReferenceDate: ack.ageReferenceDate,
      attestedAt: ack.attestedAt.toISOString(),
      authority: null,
      authorityDescription: null,
      grantId: ack.guestGrantId,
      isKiosk: ack.isKiosk,
      isProxy: false,
      kind: 'ack',
      nameEdited: false,
      relationship: null,
      statementVersion: ack.statementVersion,
      typedName: null,
      verificationMethod: ack.verificationMethod,
      verifiedAt: ack.verifiedAt?.toISOString() ?? null,
    })
    expect(ack.signerHash).toBe(createHash('sha256').update(canonical, 'utf8').digest('hex'))

    const quiet = await AppDataSource.getRepository(WorkflowAssignment).save(
      Object.assign(new WorkflowAssignment(), {
        ownerOrgId: org.id,
        createdByUserId: author.id,
        createdInOrgId: org.id,
        recipientName: 'Unverified',
        recipientEmail: null,
        recipientPhone: null,
        subjectPatientId: null,
        deliveryApp: 'care',
        deliveryMethod: 'link_only',
        verificationPolicy: 'email_otp',
        status: 'issued',
        expiresAt: new Date(Date.now() + 86_400_000),
        completedAt: null,
        isTest: false,
        deactivatedAt: null,
      }),
    )
    const def = await AppDataSource.getRepository(WorkflowDefinition).findOneByOrFail({ slug })
    const quietItem = await AppDataSource.getRepository(WorkflowAssignmentItem).save(
      Object.assign(new WorkflowAssignmentItem(), {
        workflowAssignmentId: quiet.id,
        workflowDefinitionId: def.id,
        definitionVersion: def.version,
        sequence: 0,
        isRequired: true,
        prerequisiteItemId: null,
        status: 'pending',
        completedAt: null,
      }),
    )
    const { rawToken } = await createMagicLinkGrant(AppDataSource, {
      assignmentId: quiet.id,
      issuedByUserId: author.id,
      expiresAt: quiet.expiresAt,
      verificationRequired: true,
    })
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: rawToken })
      .expect(200)
    const opened = await guest.get(`/guest/items/${quietItem.id}`).expect(200)
    await guest
      .post(`/guest/items/${quietItem.id}/submit`)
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
    const quietResponse = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: quietItem.id,
    })
    const unverified = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      workflowResponseId: quietResponse.id,
      kind: 'ack',
    })
    expect(unverified.verificationMethod).toBe('unverified')
    expect(unverified.verifiedAt).toBeNull()
  })

  it('blocks a second signature after the answers change, a completed packet, and a missing grant', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const slug = await publishForm([treatment])
    const opened = await claimItem(slug)
    const doc = opened.item.body.signaturePresentations.sign[treatment]
    const seen = { [treatment]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const answers = {
      legal_name: 'Ada Lovelace',
      sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
    }
    const missing = await opened.guest.post(`/guest/items/${opened.itemId}/submit`).send({
      answers: { legal_name: 'Ada Lovelace' },
      signatureSeen: seen,
    })
    expect(missing.status).toBe(422)
    expect(JSON.stringify(missing.body)).toContain('This question is required')
    await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    const edited = {
      ...answers,
      legal_name: 'Ada King',
      sign: { typedName: 'Ada King', accepted: true, proxy: null },
    }
    await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .send({ answers: edited, signatureSeen: seen })
      .expect(200)
    await opened.guest
      .post(`/guest/items/${opened.itemId}/submit`)
      .send({ answers: edited, signatureSeen: seen })
      .expect(200)
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: opened.itemId,
    })
    const signed = await AppDataSource.getRepository(QuestionnaireAttestation).count({
      where: { workflowResponseId: response.id, kind: 'signature' },
    })
    expect(signed).toBe(2)
    const later = await opened.guest.post(`/guest/items/${opened.itemId}/attest`).send({
      answers: edited,
      signatureSeen: seen,
    })
    expect(later.status).toBe(401)
    const signedAfter = await AppDataSource.getRepository(QuestionnaireAttestation).count({
      where: { workflowResponseId: response.id, kind: 'signature' },
    })
    expect(signedAfter).toBe(2)
    const again = await opened.guest.get(`/guest/items/${opened.itemId}`).expect(200)
    expect(again.body.signaturePresentations).toBeUndefined()

    const other = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `No grant ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(OrgFeatureGrant).save(
      AppDataSource.getRepository(OrgFeatureGrant).create({
        orgId: other.id,
        roleKey: 'platform_admin',
        featureKey: 'guest-workflow-access',
        enabled: true,
      }),
    )
    current = operatorPrincipal(author.id, other.id, other.slug)
    const hidden = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: slug })
      .expect(201)
    const hiddenGuest = request.agent(makeTestApp(() => undefined))
    await hiddenGuest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: hidden.body.grantToken })
      .expect(200)
    const hiddenPacket = await hiddenGuest.get('/guest/packet').expect(200)
    const hiddenItem = await hiddenGuest.get(`/guest/items/${hiddenPacket.body.items[0].id}`)
    expect(hiddenItem.status).toBe(403)
    expect(JSON.stringify(hiddenItem.body)).not.toContain('Notice')
    expect(JSON.stringify(hiddenItem.body)).not.toContain('electronically')
    current = operatorPrincipal(author.id, org.id, org.slug)

    const before = await AppDataSource.getRepository(QuestionnaireAttestation).count()
    await agent
      .post(
        `/api/questionnaires/${slug}/${opened.assignment.body.definitionVersion ?? 1}/test-response`,
      )
      .send({ answers: edited })
    const after = await AppDataSource.getRepository(QuestionnaireAttestation).count()
    expect(after).toBe(before)
  })

  it('resolves a review once, hides a mismatch, and keeps the attestation row fixed', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const slug = await publishForm([treatment])
    const opened = await claimItem(slug)
    const doc = opened.item.body.signaturePresentations.sign[treatment]
    const seen = { [treatment]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const answers = {
      legal_name: 'Ada Lovelace',
      sign: {
        typedName: 'Proxy Person',
        accepted: true,
        proxy: {
          relationship: 'caregiver',
          authority: 'healthcare_poa',
          authorityDescription: 'POA',
        },
      },
    }
    await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    await opened.guest
      .post(`/guest/items/${opened.itemId}/submit`)
      .send({ answers, signatureSeen: seen })
      .expect(200)
    const response = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: opened.itemId,
    })
    const review = await AppDataSource.getRepository(AttestationReview).findOneByOrFail({
      workflowResponseId: response.id,
      reason: 'verify_authority',
    })
    const noPhi = { ...current, canAccessPhi: false }
    const previous = current
    current = noPhi
    await agent
      .post(`/api/attestation-reviews/${review.slug}/resolution`)
      .send({ status: 'verified' })
      .expect(403)
    current = previous
    const read = await agent
      .get(`/api/questionnaires/responses/${response.id}`)
      .query({ orgSlug: org.slug })
      .expect(200)
    expect(read.body.signature.attestations[0].mismatch).toBe(false)
    expect(JSON.stringify(read.body.signature)).not.toContain('userAgent')
    await agent
      .post(`/api/attestation-reviews/${review.slug}/resolution`)
      .send({ status: 'verified' })
      .expect(200)
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'ATTESTATION_REVIEW_RESOLVED', resourceId: review.id },
      order: { id: 'DESC' },
    })
    expect(JSON.stringify(audit?.details ?? {})).not.toContain('Proxy Person')
    const attestation = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail(
      {
        workflowResponseId: response.id,
        kind: 'signature',
      },
    )
    expect(attestation.typedName).toBe('Proxy Person')
    await agent
      .post(`/api/attestation-reviews/${review.slug}/resolution`)
      .send({ status: 'not_verified' })
      .expect(409)
    response.answers = { legal_name: 'Changed', sign: { accepted: true } }
    await AppDataSource.getRepository(WorkflowResponse).save(response)
    const mismatched = await agent
      .get(`/api/questionnaires/responses/${response.id}`)
      .query({ orgSlug: org.slug })
      .expect(200)
    expect(mismatched.body.signature.attestations[0].mismatch).toBe(true)

    const elsewhere = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Other ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(OrgFeatureGrant).save(
      AppDataSource.getRepository(OrgFeatureGrant).create({
        orgId: elsewhere.id,
        roleKey: 'platform_admin',
        featureKey: 'intake.signature',
        enabled: true,
      }),
    )
    current = operatorPrincipal(author.id, elsewhere.id, elsewhere.slug)
    await agent
      .post(`/api/attestation-reviews/${review.slug}/resolution`)
      .send({ status: 'verified' })
      .expect(404)
    current = operatorPrincipal(author.id, org.id, org.slug)

    await expect(
      AppDataSource.query('DELETE FROM workflow_response WHERE id = ?', [response.id]),
    ).rejects.toThrow()
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: opened.assignment.body.assignmentSlug,
    })
    assignment.status = 'draft'
    await AppDataSource.getRepository(WorkflowAssignment).save(assignment)
    await expect(removeAssignmentItem(AppDataSource, assignment, opened.itemId)).rejects.toThrow(
      /submitted/,
    )
    await expect(
      new QuestionnaireAttestation1745645100143().down(AppDataSource.createQueryRunner()),
    ).rejects.toThrow(/evidence/)
  })

  it('ends a kiosk grant on logout and when the idle deadline passes with no request', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const slug = await publishForm([treatment])
    const opened = await claimItem(slug)
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: opened.assignment.body.assignmentSlug,
    })
    const created = await createKioskGrant(AppDataSource, {
      assignmentId: assignment.id,
      issuedByUserId: author.id,
    })
    const cap = created.grant.expiresAt.getTime()
    const guest = request.agent(makeTestApp(() => undefined))
    const claimed = await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: created.rawToken })
      .expect(200)
    expect(claimed.body.kiosk).toBe(true)
    const grant = await AppDataSource.getRepository(WorkflowAccessGrant).findOneByOrFail({
      id: created.grant.id,
    })
    const remaining = grant.expiresAt.getTime() - Date.now()
    expect(remaining).toBeGreaterThan(4 * 60 * 1000)
    expect(remaining).toBeLessThan(6 * 60 * 1000)
    expect(grant.expiresAt.getTime()).toBeLessThanOrEqual(cap)
    await guest.get('/guest/packet').expect(200)
    const afterRead = await AppDataSource.getRepository(WorkflowAccessGrant).findOneByOrFail({
      id: grant.id,
    })
    expect(afterRead.expiresAt.getTime()).toBe(grant.expiresAt.getTime())
    await guest.post('/guest/kiosk-activity').set('X-Quiver-Kiosk-Activity', '1').expect(204)
    const afterActivity = await AppDataSource.getRepository(WorkflowAccessGrant).findOneByOrFail({
      id: grant.id,
    })
    expect(afterActivity.expiresAt.getTime()).toBeGreaterThan(grant.expiresAt.getTime())
    expect(afterActivity.expiresAt.getTime()).toBeLessThanOrEqual(cap)
    await guest.post('/guest/logout').expect(204)
    const revoked = await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: created.rawToken })
    expect(revoked.status).not.toBe(200)

    const second = await createKioskGrant(AppDataSource, {
      assignmentId: assignment.id,
      issuedByUserId: author.id,
    })
    const quiet = request.agent(makeTestApp(() => undefined))
    await quiet
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: second.rawToken })
      .expect(200)
    await AppDataSource.query('UPDATE workflow_access_grant SET expires_at = ? WHERE id = ?', [
      new Date(Date.now() - 1000),
      second.grant.id,
    ])
    const lateRead = await quiet.get('/guest/packet')
    expect(lateRead.status).toBe(401)
    const ended = await AppDataSource.getRepository(WorkflowAccessGrant).findOneByOrFail({
      id: second.grant.id,
    })
    expect(ended.revokedAt).not.toBeNull()
    const late = await request
      .agent(makeTestApp(() => undefined))
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: second.rawToken })
    expect(late.status).not.toBe(200)

    const third = await createKioskGrant(AppDataSource, {
      assignmentId: assignment.id,
      issuedByUserId: author.id,
    })
    await AppDataSource.query('UPDATE workflow_access_grant SET expires_at = ? WHERE id = ?', [
      new Date(Date.now() - 1000),
      third.grant.id,
    ])
    const untouched = await request
      .agent(makeTestApp(() => undefined))
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: third.rawToken })
    expect(untouched.status).not.toBe(200)
  })

  it('refuses a signature document on a consent item, a mismatched override, and an unverified attest', async () => {
    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const consentDraft = await agent
      .post('/api/questionnaires')
      .send({
        slug: generateSlug(),
        title: 'Ack of a signature',
        isPhi: false,
        schema: {
          schemaVersion: 1,
          sections: [{ id: 'main', title: 'Main', order: 0 }],
          questions: [
            {
              id: 'choice',
              type: 'consent',
              prompt: 'Notice',
              documentKey: treatment,
              required: false,
              sectionId: 'main',
              order: 0,
            },
          ],
        },
      })
      .expect(201)
    const blockedPublish = await agent
      .post(`/api/questionnaires/${consentDraft.body.slug}/publish`)
      .send({ version: consentDraft.body.version })
    expect(blockedPublish.status).toBe(409)

    const mismatch = await agent.post('/api/consent-documents').send({
      documentKey: treatment,
      consentType: 'informational',
      title: 'Notice',
      summary: 'Short',
      body: 'Full text',
    })
    expect(mismatch.status).toBe(409)

    const slug = generateSlug()
    const draft = await agent
      .post('/api/questionnaires')
      .send({ slug, title: 'Sign', isPhi: true, schema: signatureSchema([treatment]) })
      .expect(201)
    const definition = await AppDataSource.getRepository(WorkflowDefinition).findOneByOrFail({
      slug,
      status: 'draft',
    })
    definition.isPhi = false
    await AppDataSource.getRepository(WorkflowDefinition).save(definition)
    const phiPublish = await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
    expect(phiPublish.status).toBe(409)
    definition.isPhi = true
    await AppDataSource.getRepository(WorkflowDefinition).save(definition)
    await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: draft.body.version })
      .expect(200)

    const home = await createAssignment(AppDataSource, current, {
      recipientName: 'Home',
      verificationPolicy: 'none',
      items: [],
    })
    const published = await AppDataSource.getRepository(WorkflowDefinition).findOneByOrFail({
      slug,
      status: 'published',
    })
    published.isPhi = false
    await AppDataSource.getRepository(WorkflowDefinition).save(published)
    await expect(addAssignmentItem(AppDataSource, home, { definitionSlug: slug })).rejects.toThrow(
      /PHI form/,
    )
    published.isPhi = true
    await AppDataSource.getRepository(WorkflowDefinition).save(published)

    const bare = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `No signature ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(OrgFeatureGrant).save(
      AppDataSource.getRepository(OrgFeatureGrant).create({
        orgId: bare.id,
        roleKey: 'platform_admin',
        featureKey: 'guest-workflow-access',
        enabled: true,
      }),
    )
    const foreign = await createAssignment(
      AppDataSource,
      operatorPrincipal(author.id, bare.id, bare.slug),
      {
        recipientName: 'Foreign',
        verificationPolicy: 'none',
        items: [],
      },
    )
    await expect(
      addAssignmentItem(AppDataSource, foreign, { definitionSlug: slug }),
    ).rejects.toThrow(/not enabled/)

    const quiet = await createAssignment(AppDataSource, current, {
      recipientName: 'Unverified',
      verificationPolicy: 'email_otp',
      items: [{ definitionSlug: slug }],
    })
    const { rawToken } = await createMagicLinkGrant(AppDataSource, {
      assignmentId: quiet.id,
      issuedByUserId: author.id,
      expiresAt: quiet.expiresAt,
      verificationRequired: true,
    })
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextClaimForwardedFor())
      .send({ token: rawToken })
      .expect(200)
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      workflowAssignmentId: quiet.id,
    })
    const before = await AppDataSource.getRepository(QuestionnaireAttestation).count()
    const refused = await guest.post(`/guest/items/${item.id}/attest`).send({
      answers: {
        legal_name: 'Ada Lovelace',
        sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
      },
      signatureSeen: {},
    })
    expect(refused.status).toBe(403)
    expect(JSON.stringify(refused.body)).not.toContain('Ada Lovelace')
    expect(await AppDataSource.getRepository(QuestionnaireAttestation).count()).toBe(before)
  })

  it('covers signature branches the main path does not take', async () => {
    expect(signatureQuestions(null)).toEqual([])
    expect(signatureQuestions({})).toEqual([])
    expect(signatureQuestions({ questions: 'no' })).toEqual([])
    expect(deviceClass(null, true)).toBe('kiosk/other')
    expect(deviceClass('Mozilla Edg/1', false)).toBe('remote/edge')
    expect(deviceClass('Chrome/1', false)).toBe('remote/chrome')
    expect(deviceClass('CriOS/1', false)).toBe('remote/chrome')
    expect(deviceClass('Firefox/1', false)).toBe('remote/firefox')
    expect(deviceClass('FxiOS/1', true)).toBe('kiosk/firefox')
    expect(deviceClass('Safari/1', false)).toBe('remote/safari')
    const openedAt = new Date('2026-03-12T23:00:00.000Z')
    expect(
      verificationSnapshot({
        policy: 'email_otp',
        verifiedAt: openedAt,
        kiosk: true,
        isTest: false,
        verified: true,
      }).method,
    ).toBe('kiosk')
    expect(
      verificationSnapshot({
        policy: 'none',
        verifiedAt: null,
        kiosk: false,
        isTest: false,
        verified: true,
      }),
    ).toEqual({ method: 'none', verifiedAt: null })
    expect(
      verificationSnapshot({
        policy: 'email_otp',
        verifiedAt: openedAt,
        kiosk: false,
        isTest: false,
        verified: true,
      }).method,
    ).toBe('email_otp')
    expect(() =>
      verificationSnapshot({
        policy: 'knowledge',
        verifiedAt: null,
        kiosk: false,
        isTest: false,
        verified: true,
      }),
    ).toThrow(/Verification required/)

    const missingKey = `missing_${generateSlug().slice(0, 8)}`
    await expect(
      assertSignatureCatalogPublishable(AppDataSource, signatureSchema([missingKey])),
    ).rejects.toThrow(/published signature document/)
    const informational = `info_${generateSlug().slice(0, 8)}`
    await publishConsent(informational, 'informational')
    const wrongType = await agent
      .post('/api/questionnaires')
      .send({
        slug: generateSlug(),
        title: 'Wrong type',
        isPhi: true,
        schema: signatureSchema([informational]),
      })
      .expect(201)
    const refusedType = await agent
      .post(`/api/questionnaires/${wrongType.body.slug}/publish`)
      .send({ version: wrongType.body.version })
    expect(refusedType.status).toBe(409)

    const treatment = `tx_${generateSlug().slice(0, 8)}`
    await publishConsent(treatment, 'treatment')
    const slug = await publishForm([treatment])
    const opened = await claimItem(slug)
    const doc = opened.item.body.signaturePresentations.sign[treatment]
    const seen = { [treatment]: { version: doc.versionNumber, contentHash: doc.contentHash } }
    const stale = await opened.guest.post(`/guest/items/${opened.itemId}/attest`).send({
      answers: {
        legal_name: 'Ada Lovelace',
        sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
      },
      signatureSeen: [],
    })
    expect(stale.status).toBe(409)
    const partial = await opened.guest.post(`/guest/items/${opened.itemId}/attest`).send({
      answers: {
        legal_name: 'Ada Lovelace',
        sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
      },
      signatureSeen: { [treatment]: null },
    })
    expect(partial.status).toBe(409)
    await opened.guest
      .post(`/guest/items/${opened.itemId}/attest`)
      .unset('User-Agent')
      .send({
        answers: {
          legal_name: 'Ada Lovelace',
          sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
        },
        signatureSeen: seen,
      })
      .expect(200)
    const elsewhere = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Other patient ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    const run = await AppDataSource.getRepository(CdrIngestionRun).save(
      Object.assign(new CdrIngestionRun(), {
        orgId: elsewhere.id,
        slug: generateSlug(),
        importMechanism: 2,
        sourceRef: 'signature',
        startedAt: new Date('2026-01-01T00:00:00.000Z'),
        status: 'succeeded',
      }),
    )
    const capture = await AppDataSource.getRepository(CdrSourceCapture).save(
      Object.assign(new CdrSourceCapture(), {
        orgId: elsewhere.id,
        slug: generateSlug(),
        firstRunId: run.id,
        lastRunId: run.id,
        ehrSystem: 1,
        ehrRecordKind: 'patient',
        ehrRecordId: generateSlug(),
        payloadHash: 'd'.repeat(64),
        hashVersion: 1,
        rawPayload: {},
        firstSeenAt: new Date('2026-01-01T00:00:00.000Z'),
        lastSeenAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    )
    const stranger = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: elsewhere.id,
        sourceCaptureId: capture.id,
        givenName: 'Other',
        familyName: 'Org',
        dateOfBirth: null,
        deactivatedAt: null,
      }),
    )
    const second = await claimItem(slug)
    const secondDoc = second.item.body.signaturePresentations.sign[treatment]
    const secondAssignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: second.assignment.body.assignmentSlug,
    })
    secondAssignment.subjectPatientId = stranger.id
    await AppDataSource.getRepository(WorkflowAssignment).save(secondAssignment)
    await second.guest
      .post(`/guest/items/${second.itemId}/attest`)
      .set('User-Agent', 'Mozilla/5.0 Safari/17')
      .send({
        answers: {
          legal_name: 'Ada Lovelace',
          sign: { typedName: 'Ada Lovelace', accepted: true, proxy: null },
        },
        signatureSeen: {
          [treatment]: { version: secondDoc.versionNumber, contentHash: secondDoc.contentHash },
        },
      })
      .expect(200)

    const answers = { choice: 'agree' }
    const canonical = signatureAnswersCanonical({
      answers,
      questionnaireVersionId: 1,
      consents: [],
    })
    expect(
      hashesMatch(
        {
          definitionVersion: 1,
          consentVersions: [],
          answersHash: createHash('sha256').update(canonical, 'utf8').digest('hex'),
          ageReferenceDate: '2026-11-12',
          attestedAt: openedAt,
          proxyAuthority: null,
          proxyAuthorityDescription: null,
          guestGrantId: 1,
          isKiosk: false,
          isProxy: false,
          kind: 'ack',
          nameEdited: false,
          proxyRelationship: null,
          statementVersion: '1',
          typedName: null,
          verificationMethod: 'unverified',
          verifiedAt: null,
          signerHash: 'none',
        } as QuestionnaireAttestation,
        answers,
      ),
    ).toBe(false)
    await agent
      .post('/api/attestation-reviews/missing-review/resolution')
      .send({ status: 'verified' })
      .expect(404)
  })

  it('lets only the test purge user delete an attestation row', async () => {
    expect(consentPurgeTestAllowed(process.env.DB_HOST)).toBe(true)
    const password = `${generateSlug()}${generateSlug()}`
    const database = process.env.DB_NAME ?? 'quiver_test'
    const mysql = requireFromApi('mysql2/promise') as {
      createConnection: (options: {
        host: string
        port: number
        user: string
        password: string
        database: string
      }) => Promise<{
        query: (sql: string, values?: unknown[]) => Promise<unknown>
        end: () => Promise<void>
      }>
    }
    let purge:
      | { query: (sql: string, values?: unknown[]) => Promise<unknown>; end: () => Promise<void> }
      | undefined
    try {
      await expect(
        AppDataSource.query('UPDATE questionnaire_attestation SET typed_name = ? WHERE id > 0', [
          'x',
        ]),
      ).rejects.toThrow(/append-only/)
      await expect(
        AppDataSource.query('DELETE FROM questionnaire_attestation WHERE id > 0'),
      ).rejects.toThrow(/append-only/)
      for (const host of ['%', 'localhost']) {
        await AppDataSource.query(`DROP USER IF EXISTS '${CONSENT_PURGE_DB_USER}'@'${host}'`)
        await AppDataSource.query(
          `CREATE USER '${CONSENT_PURGE_DB_USER}'@'${host}' IDENTIFIED BY '${password}'`,
        )
        await AppDataSource.query(
          `GRANT SELECT, DELETE ON \`${database}\`.questionnaire_attestation TO '${CONSENT_PURGE_DB_USER}'@'${host}'`,
        )
      }
      purge = await mysql.createConnection({
        host: process.env.DB_HOST ?? '127.0.0.1',
        port: Number(process.env.DB_PORT ?? 3306),
        user: CONSENT_PURGE_DB_USER,
        password,
        database,
      })
      await expect(
        purge.query('UPDATE questionnaire_attestation SET typed_name = ? WHERE id > 0', ['x']),
      ).rejects.toThrow(/append-only|denied/)
      const deleted = await purge.query('DELETE FROM questionnaire_attestation WHERE id > 0')
      const header = Array.isArray(deleted) ? deleted[0] : deleted
      expect((header as { affectedRows?: number }).affectedRows ?? 0).toBeGreaterThan(0)
    } finally {
      await purge?.end()
      for (const host of ['%', 'localhost']) {
        await AppDataSource.query(`DROP USER IF EXISTS '${CONSENT_PURGE_DB_USER}'@'${host}'`)
      }
    }
  })
})
