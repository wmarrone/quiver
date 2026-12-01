import { createRequire } from 'node:module'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'
import type { Connection } from 'mysql2/promise'

const requireFromApi = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const cookieParser = requireFromApi('cookie-parser')
const express = requireFromApi('express')
const session = requireFromApi('express-session')
import {
  DEFAULT_KIOSK_GRANT_MAX_USES,
  PLATFORM_ORG_TYPE_CODE,
  generateSlug,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import {
  CONSENT_PURGE_DB_USER,
  consentPurgeTestAllowed,
} from '../../../apps/api/src/services/consent/consentPurgeUser'
import {
  assertSignaturePhi,
  deviceClass,
  recordSignaturesOnSubmit,
  responseHasAttestation,
  signatureQuestions,
  verificationSnapshot,
} from '../../../apps/api/src/services/signature/attestationService'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { QuestionnaireAttestation } from '../../../apps/api/src/entities/QuestionnaireAttestation'
import { User } from '../../../apps/api/src/entities/User'
import { WorkflowAccessGrant } from '../../../apps/api/src/entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../../apps/api/src/entities/WorkflowResponse'
import { QuestionnaireAttestation1745645100143 } from '../../../apps/api/src/migrations/1745645100143-QuestionnaireAttestation'
import { createKioskGrant } from '../../../apps/api/src/services/guest/workflowGrantService'
import { createAssignment } from '../../../apps/api/src/services/workflows/workflowAssignmentService'
import { createAuditContextMiddleware } from '../../../apps/api/src/middleware/auditContext'
import { createOrgContextMiddleware } from '../../../apps/api/src/middleware/orgContext'
import { createConsentDocumentsRouter } from '../../../apps/api/src/routes/consent'
import { createGuestRouter } from '../../../apps/api/src/routes/guest'
import { createQuestionnairesRouter } from '../../../apps/api/src/routes/questionnaires'
import { createTypeOrmSessionStore } from '../../../apps/api/src/session/typeOrmSessionStore'
import { getGuestSessionCookieName } from '../../../apps/api/src/config/env'
import { sessionCookieConfig } from '../../../apps/api/src/app'
import type { Principal } from '../../../apps/api/src/types/principal'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { describeDb } from '../setup'

let nextIpOctet = 120
function nextForwardedFor(): string {
  nextIpOctet += 1
  return `198.51.100.${nextIpOctet}`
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
    secret: 'integration-test-sig-secret-32chars!!',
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
  app.use('/guest', guestSession, createGuestRouter(AppDataSource))
  return app
}

function signatureFormSchema(documentKeys: string[], opts?: { required?: boolean }) {
  return {
    schemaVersion: 1,
    sections: [{ id: 'main', title: 'Main', order: 0 }],
    questions: [
      {
        id: 'patient_name',
        type: 'free_text',
        prompt: 'Full name',
        required: true,
        multiline: false,
        sectionId: 'main',
        order: 0,
      },
      {
        id: 'sig',
        type: 'signature',
        prompt: 'Signature',
        namePath: 'patient_name',
        documentKeys,
        required: opts?.required ?? true,
        sectionId: 'main',
        order: 1,
      },
    ],
  }
}

function seenFromItem(
  presentations: Record<string, Record<string, { versionNumber: number; contentHash: string }>>,
) {
  const out: Record<string, Record<string, { version: number; contentHash: string }>> = {}
  for (const [qid, docs] of Object.entries(presentations)) {
    out[qid] = {}
    for (const [key, doc] of Object.entries(docs)) {
      out[qid][key] = { version: doc.versionNumber, contentHash: doc.contentHash }
    }
  }
  return out
}

describeDb('questionnaire signature (QVR-52 simplified)', () => {
  let org: Org
  let admin: User
  let current: Principal
  let agent: ReturnType<typeof request.agent>
  let captureId: number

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
        name: `Sig ${generateSlug()}`,
        type: PLATFORM_ORG_TYPE_CODE,
        isHipaaCe: false,
        deactivatedAt: null,
      }),
    )
    admin = await AppDataSource.getRepository(User).save(
      Object.assign(new User(), {
        email: `sig-admin-${generateSlug()}@ex.com`,
        firstName: 'S',
        lastName: 'Admin',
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
    const run = await AppDataSource.getRepository(CdrIngestionRun).save(
      Object.assign(new CdrIngestionRun(), {
        orgId: org.id,
        slug: generateSlug(),
        importMechanism: 2,
        sourceRef: 'sig',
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
        payloadHash: 'd'.repeat(64),
        hashVersion: 1,
        rawPayload: {},
        firstSeenAt: new Date('2026-11-01T00:00:00.000Z'),
        lastSeenAt: new Date('2026-11-01T00:00:00.000Z'),
      }),
    )
    captureId = capture.id
    current = operatorPrincipal(admin.id, org.id, org.slug)
    agent = request.agent(makeTestApp(() => current))
  })

  async function publishDoc(documentKey: string, consentType: string, body = 'Document body') {
    current = operatorPrincipal(admin.id, org.id, org.slug)
    const created = await agent
      .post('/api/consent-documents')
      .send({
        documentKey,
        consentType,
        title: `Title ${documentKey}`,
        summary: 'Summary text',
        body,
        scope: 'platform',
      })
      .expect(201)
    await agent
      .post(`/api/consent-documents/${created.body.slug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)
    return created.body.slug as string
  }

  async function publishSignatureForm(
    documentKeys: string[],
    opts?: { isPhi?: boolean; schema?: Record<string, unknown> },
  ) {
    const slug = generateSlug()
    const created = await agent.post('/api/questionnaires').send({
      slug,
      title: 'Signature Intake',
      isPhi: opts?.isPhi ?? true,
      schema: opts?.schema ?? signatureFormSchema(documentKeys),
    })
    if (created.status !== 201) {
      return { slug, status: created.status }
    }
    const published = await agent
      .post(`/api/questionnaires/${slug}/publish`)
      .send({ version: created.body.version })
    return { slug, status: published.status }
  }

  async function openGuestItem(
    definitionSlug: string,
    opts?: {
      patientId?: number | null
      policy?: 'none' | 'email_otp'
      isTest?: boolean
    },
  ) {
    const created = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug })
      .expect(201)
    const assignment = await AppDataSource.getRepository(WorkflowAssignment).findOneByOrFail({
      slug: created.body.assignmentSlug as string,
    })
    if (opts?.patientId !== undefined) assignment.subjectPatientId = opts.patientId
    if (opts?.policy !== undefined) assignment.verificationPolicy = opts.policy
    if (opts?.isTest !== undefined) assignment.isTest = opts.isTest
    await AppDataSource.getRepository(WorkflowAssignment).save(assignment)
    const guest = request.agent(makeTestApp(() => undefined))
    await guest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextForwardedFor())
      .send({ token: created.body.grantToken })
      .expect(200)
    const packet = await guest.get('/guest/packet').expect(200)
    const itemId = packet.body.items[0].id as number
    const item = await guest.get(`/guest/items/${itemId}`).expect(200)
    return {
      guest,
      itemId,
      assignment,
      seen: seenFromItem(item.body.signaturePresentations),
      grantToken: created.body.grantToken as string,
    }
  }

  it('enforces isPhi and published signature documents at catalog publish time', async () => {
    const infoKey = `info_${generateSlug().slice(0, 8)}`
    await publishDoc(infoKey, 'informational')
    const txKey = `tx_${generateSlug().slice(0, 8)}`
    await publishDoc(txKey, 'treatment')

    // Non-signature consent type cannot be referenced by a signature question.
    const badType = await publishSignatureForm([infoKey])
    expect(badType.status).toBe(409)

    // Missing document key cannot be published.
    const missing = await publishSignatureForm(['missing_sig_doc'])
    expect(missing.status).toBe(409)

    // Signature definition must set isPhi: true.
    const nonPhi = await publishSignatureForm([txKey], { isPhi: false })
    expect(nonPhi.status).toBe(409)

    // Valid PHI definition with published signature document publishes cleanly.
    const good = await publishSignatureForm([txKey])
    expect(good.status).toBe(200)
  })

  it('records signature atomically on submit, tracks nameEdited, strips draft text, and exposes read-only staff view', async () => {
    const txKey = `tx_${generateSlug().slice(0, 8)}`
    await publishDoc(txKey, 'treatment')
    const form = await publishSignatureForm([txKey])
    expect(form.status).toBe(200)

    const opened = await openGuestItem(form.slug, { policy: 'none', isTest: false })

    // Retired endpoints return 404.
    await opened.guest.post(`/guest/items/${opened.itemId}/attest`).send({}).expect(404)
    await opened.guest.post('/guest/kiosk-activity').expect(404)
    await agent.post('/api/attestation-reviews/any-slug/resolution').send({}).expect(404)

    // Draft save strips typedName and proxy down to { accepted }.
    await opened.guest
      .put(`/guest/items/${opened.itemId}/response`)
      .send({
        answers: {
          patient_name: 'Jane Doe',
          sig: { typedName: 'Jane Doe', accepted: true, proxy: null },
        },
      })
      .expect(200)
    const draftRow = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: opened.itemId,
    })
    expect(draftRow.answers.sig).toEqual({ accepted: true })

    // Blank typedName fails with 422 and rolls back submit atomically.
    const blank = await opened.guest.post(`/guest/items/${opened.itemId}/submit`).send({
      answers: {
        patient_name: 'Jane Doe',
        sig: { typedName: '   ', accepted: true, proxy: null },
      },
      signatureSeen: opened.seen,
    })
    expect(blank.status).toBe(422)
    const afterBlank = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      id: draftRow.id,
    })
    expect(afterBlank.status).toBe('in_progress')
    expect(await responseHasAttestation(AppDataSource, draftRow.id)).toBe(false)

    // Valid submit with edited name records attestation atomically.
    await opened.guest
      .post(`/guest/items/${opened.itemId}/submit`)
      .set('User-Agent', 'Mozilla/5.0 Chrome/120.0')
      .send({
        answers: {
          patient_name: 'Jane Doe',
          sig: { typedName: 'Jane M. Doe', accepted: true, proxy: null },
        },
        signatureSeen: opened.seen,
      })
      .expect(200)

    const stored = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      workflowResponseId: draftRow.id,
    })
    expect(stored.typedName).toBe('Jane M. Doe')
    expect(stored.nameEdited).toBe(true)
    expect(stored.isProxy).toBe(false)
    expect(stored.verificationMethod).toBe('none')
    expect(stored.deviceClass).toBe('remote/chrome')
    expect(stored.consentVersions.map((c) => c.documentKey)).toEqual([txKey])
    expect(stored.excludedDocumentKeys).toEqual([])
    expect(await responseHasAttestation(AppDataSource, draftRow.id)).toBe(true)

    // Audit emitted without typedName PHI in details.
    const audit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'GUEST_ATTESTATION_RECORDED', resourceId: draftRow.id },
      order: { id: 'DESC' },
    })
    expect(audit?.details).toMatchObject({ attestationSlugs: [stored.slug] })
    expect(JSON.stringify(audit?.details)).not.toContain('Jane')

    // Staff read with PHI access shows read-only signature view + unverified flag, no IP/UA.
    current = operatorPrincipal(admin.id, org.id, org.slug)
    const staffRead = await agent
      .get(`/api/questionnaires/responses/${draftRow.id}?orgSlug=${org.slug}`)
      .expect(200)
    expect(staffRead.body.signature.attestations).toHaveLength(1)
    expect(staffRead.body.signature.attestations[0]).toMatchObject({
      slug: stored.slug,
      questionId: 'sig',
      typedName: 'Jane M. Doe',
      nameEdited: true,
      isProxy: false,
      deviceClass: 'remote/chrome',
      verificationMethod: 'none',
      unverified: true,
      signedDocumentKeys: [txKey],
      excludedDocumentKeys: [],
    })
    expect(staffRead.body.signature.attestations[0]).not.toHaveProperty('ip')
    expect(staffRead.body.signature.attestations[0]).not.toHaveProperty('userAgent')

    // Staff without PHI access is denied (403 on PHI response).
    current = { ...operatorPrincipal(admin.id, org.id, org.slug), canAccessPhi: false }
    await agent.get(`/api/questionnaires/responses/${draftRow.id}?orgSlug=${org.slug}`).expect(403)
    current = operatorPrincipal(admin.id, org.id, org.slug)

    // Non-test response cannot be deleted via removeTestResponse (404), and a test response with attestation evidence is refused (409).
    await agent
      .delete(`/api/questionnaires/responses/${draftRow.id}?orgSlug=${org.slug}`)
      .expect(404)
    await AppDataSource.getRepository(WorkflowResponse).update(
      { id: draftRow.id },
      { isTest: true },
    )
    await agent
      .delete(`/api/questionnaires/responses/${draftRow.id}?orgSlug=${org.slug}`)
      .expect(409)
  })

  it('rejects stale served versions with 409 /problems/consent-version-changed', async () => {
    const txKey = `tx_${generateSlug().slice(0, 8)}`
    const docSlug = await publishDoc(txKey, 'treatment', 'Version 1')
    const form = await publishSignatureForm([txKey])
    const opened = await openGuestItem(form.slug)

    // Publish v2 after guest opened the item.
    current = operatorPrincipal(admin.id, org.id, org.slug)
    await agent
      .put(`/api/consent-documents/${docSlug}`)
      .send({ title: `Title ${txKey}`, summary: 'Summary', body: 'Version 2', scope: 'platform' })
      .expect(200)
    await agent
      .post(`/api/consent-documents/${docSlug}/publish`)
      .send({ scope: 'platform' })
      .expect(201)

    const stale = await opened.guest.post(`/guest/items/${opened.itemId}/submit`).send({
      answers: {
        patient_name: 'Sam Patient',
        sig: { typedName: 'Sam Patient', accepted: true, proxy: null },
      },
      signatureSeen: opened.seen,
    })
    expect(stale.status).toBe(409)
    expect(stale.body.type).toBe('/problems/consent-version-changed')

    // Reopen records v2 served and allows submit.
    const refreshed = await opened.guest.get(`/guest/items/${opened.itemId}`).expect(200)
    await opened.guest
      .post(`/guest/items/${opened.itemId}/submit`)
      .send({
        answers: {
          patient_name: 'Sam Patient',
          sig: { typedName: 'Sam Patient', accepted: true, proxy: null },
        },
        signatureSeen: seenFromItem(refreshed.body.signaturePresentations),
      })
      .expect(200)
  })

  it('excludes roi_hipaa and financial_agreement for a caregiver without legal authority, and includes them for a POA proxy', async () => {
    const txKey = `tx_${generateSlug().slice(0, 8)}`
    const roiKey = `roi_${generateSlug().slice(0, 8)}`
    const finKey = `fin_${generateSlug().slice(0, 8)}`
    await publishDoc(txKey, 'treatment')
    await publishDoc(roiKey, 'roi_hipaa')
    await publishDoc(finKey, 'financial_agreement')
    const form = await publishSignatureForm([txKey, roiKey, finKey])

    const caregiver = await openGuestItem(form.slug)
    await caregiver.guest
      .post(`/guest/items/${caregiver.itemId}/submit`)
      .send({
        answers: {
          patient_name: 'Pat Patient',
          sig: {
            typedName: 'Chris Caregiver',
            accepted: true,
            proxy: {
              relationship: 'caregiver',
              authority: null,
              authorityDescription: '',
            },
          },
        },
        signatureSeen: caregiver.seen,
      })
      .expect(200)
    const cgResp = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: caregiver.itemId,
    })
    const cgAtt = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      workflowResponseId: cgResp.id,
    })
    expect(cgAtt.consentVersions.map((c) => c.documentKey)).toEqual([txKey])
    expect(cgAtt.excludedDocumentKeys).toEqual([roiKey, finKey])

    const poa = await openGuestItem(form.slug)
    await poa.guest
      .post(`/guest/items/${poa.itemId}/submit`)
      .send({
        answers: {
          patient_name: 'Pat Patient',
          sig: {
            typedName: 'Morgan POA',
            accepted: true,
            proxy: {
              relationship: 'adult_child',
              authority: 'healthcare_poa',
              authorityDescription: 'Durable healthcare power of attorney on file',
            },
          },
        },
        signatureSeen: poa.seen,
      })
      .expect(200)
    const poaResp = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: poa.itemId,
    })
    const poaAtt = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      workflowResponseId: poaResp.id,
    })
    expect(poaAtt.consentVersions.map((c) => c.documentKey)).toEqual([txKey, roiKey, finKey])
    expect(poaAtt.excludedDocumentKeys).toEqual([])
  })

  it('requires parent/guardian proxy only for a known minor and allows adult self-signing when DOB is null or unlinked', async () => {
    const txKey = `tx_${generateSlug().slice(0, 8)}`
    await publishDoc(txKey, 'treatment')
    const form = await publishSignatureForm([txKey])

    const minorYear = new Date().getUTCFullYear() - 10
    const minorPatient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: captureId,
        givenName: 'Kid',
        familyName: 'Minor',
        dateOfBirth: `${minorYear}-06-15`,
        deactivatedAt: null,
      }),
    )
    const nullDobPatient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: captureId,
        givenName: 'NoDob',
        familyName: 'Patient',
        dateOfBirth: null,
        deactivatedAt: null,
      }),
    )

    // Known minor cannot self-sign or use a caregiver proxy.
    const minorOpen = await openGuestItem(form.slug, { patientId: minorPatient.id })
    const minorSelf = await minorOpen.guest.post(`/guest/items/${minorOpen.itemId}/submit`).send({
      answers: {
        patient_name: 'Kid Minor',
        sig: { typedName: 'Kid Minor', accepted: true, proxy: null },
      },
      signatureSeen: minorOpen.seen,
    })
    expect(minorSelf.status).toBe(422)
    expect(JSON.stringify(minorSelf.body)).toContain('A parent or legal guardian must sign this')
    expect(JSON.stringify(minorSelf.body)).not.toContain(String(minorYear))

    const minorCaregiver = await minorOpen.guest
      .post(`/guest/items/${minorOpen.itemId}/submit`)
      .send({
        answers: {
          patient_name: 'Kid Minor',
          sig: {
            typedName: 'Caregiver Name',
            accepted: true,
            proxy: { relationship: 'caregiver', authority: null, authorityDescription: '' },
          },
        },
        signatureSeen: minorOpen.seen,
      })
    expect(minorCaregiver.status).toBe(422)

    // Parent/guardian proxy succeeds for the known minor.
    await minorOpen.guest
      .post(`/guest/items/${minorOpen.itemId}/submit`)
      .send({
        answers: {
          patient_name: 'Kid Minor',
          sig: {
            typedName: 'Parent Minor',
            accepted: true,
            proxy: {
              relationship: 'parent_guardian',
              authority: 'parent_guardian_of_minor',
              authorityDescription: 'Mother',
            },
          },
        },
        signatureSeen: minorOpen.seen,
      })
      .expect(200)

    // Patient with null DOB can self-sign without blocking.
    const nullDobOpen = await openGuestItem(form.slug, { patientId: nullDobPatient.id })
    await nullDobOpen.guest
      .post(`/guest/items/${nullDobOpen.itemId}/submit`)
      .send({
        answers: {
          patient_name: 'NoDob Patient',
          sig: { typedName: 'NoDob Patient', accepted: true, proxy: null },
        },
        signatureSeen: nullDobOpen.seen,
      })
      .expect(200)
  })

  it('enforces verification gating, append-only triggers, purge user, ON DELETE RESTRICT, and single-claim kiosk privacy', async () => {
    const txKey = `tx_${generateSlug().slice(0, 8)}`
    await publishDoc(txKey, 'treatment')
    const form = await publishSignatureForm([txKey])

    // Unverified guest under email_otp is gated (403).
    const assignment = await createAssignment(
      AppDataSource,
      operatorPrincipal(admin.id, org.id, org.slug),
      {
        recipientName: 'Verify Guest',
        recipientEmail: 'verify@example.com',
        verificationPolicy: 'email_otp',
        items: [{ definitionSlug: form.slug }],
      },
    )
    const item = await AppDataSource.getRepository(WorkflowAssignmentItem).findOneByOrFail({
      workflowAssignmentId: assignment.id,
    })
    const { rawToken, grant } = await createKioskGrant(AppDataSource, {
      assignmentId: assignment.id,
      issuedByUserId: admin.id,
    })
    expect(grant.maxUses).toBe(DEFAULT_KIOSK_GRANT_MAX_USES)
    expect(grant.maxUses).toBe(1)

    // Defense-in-depth unit assertions on recordSignaturesOnSubmit & verificationSnapshot.
    await expect(
      AppDataSource.transaction((manager) =>
        recordSignaturesOnSubmit(manager, {
          orgId: org.id,
          schema: signatureFormSchema([txKey]),
          responseId: 0,
          definitionVersion: 1,
          rawAnswers: {},
          submittedAnswers: { sig: { accepted: true } },
          seen: {},
          patientId: null,
          grantId: grant.id,
          policy: 'email_otp',
          verifiedAt: null,
          kiosk: false,
          isTest: false,
          verified: false,
          deliveryApp: 'care',
          ip: null,
          userAgent: null,
          now: new Date(),
        }),
      ),
    ).rejects.toThrow(/Verification required/)
    expect(() =>
      verificationSnapshot({
        policy: 'email_otp',
        verifiedAt: null,
        kiosk: false,
        isTest: false,
        verified: true,
      }),
    ).toThrow(/Verification required/)

    // Single-claim kiosk grant: first claim succeeds, second claim with same token fails (400).
    const kioskGuest = request.agent(makeTestApp(() => undefined))
    await kioskGuest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextForwardedFor())
      .send({ token: rawToken })
      .expect(200)
    const secondGuest = request.agent(makeTestApp(() => undefined))
    await secondGuest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextForwardedFor())
      .send({ token: rawToken })
      .expect(400)

    // Kiosk submit succeeds and completes packet, revoking the grant.
    const opened = await kioskGuest.get(`/guest/items/${item.id}`).expect(200)
    await kioskGuest
      .post(`/guest/items/${item.id}/submit`)
      .send({
        answers: {
          patient_name: 'Verify Guest',
          sig: { typedName: 'Verify Guest', accepted: true, proxy: null },
        },
        signatureSeen: seenFromItem(opened.body.signaturePresentations),
      })
      .expect(200)
    const reloadedGrant = await AppDataSource.getRepository(WorkflowAccessGrant).findOneByOrFail({
      id: grant.id,
    })
    expect(reloadedGrant.revokedAt).not.toBeNull()

    // Triggers block app UPDATE/DELETE; ON DELETE RESTRICT blocks parent response/grant delete.
    const resp = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: item.id,
    })
    await expect(
      AppDataSource.query('UPDATE questionnaire_attestation SET typed_name = ? WHERE id > 0', [
        'tampered',
      ]),
    ).rejects.toThrow(/append-only/)
    await expect(
      AppDataSource.query('DELETE FROM questionnaire_attestation WHERE id > 0'),
    ).rejects.toThrow(/append-only/)
    await expect(
      AppDataSource.query('DELETE FROM workflow_response WHERE id = ?', [resp.id]),
    ).rejects.toThrow()
    await expect(
      AppDataSource.query('DELETE FROM workflow_access_grant WHERE id = ?', [grant.id]),
    ).rejects.toThrow()

    const runner = AppDataSource.createQueryRunner()
    try {
      await runner.connect()
      await expect(new QuestionnaireAttestation1745645100143().down(runner)).rejects.toThrow(
        /evidence/,
      )
    } finally {
      await runner.release()
    }

    // Purge user can DELETE from questionnaire_attestation but cannot UPDATE.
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
      for (const host of hosts) {
        await AppDataSource.query(
          `CREATE USER '${CONSENT_PURGE_DB_USER}'@'${host}' IDENTIFIED BY '${password}'`,
        )
        await AppDataSource.query(
          `GRANT SELECT, DELETE ON \`${database}\`.questionnaire_attestation TO '${CONSENT_PURGE_DB_USER}'@'${host}'`,
        )
      }
      purge = await mysql.createConnection({
        host: process.env.DB_HOST ?? '127.0.0.1',
        port: Number(process.env.DB_PORT ?? '3306'),
        user: CONSENT_PURGE_DB_USER,
        password,
        database,
      })
      await expect(
        purge.query('UPDATE questionnaire_attestation SET typed_name = ? WHERE id > 0', ['nope']),
      ).rejects.toThrow(/append-only|denied/)
      const [deleted] = await purge.query(
        'DELETE FROM questionnaire_attestation WHERE workflow_response_id = ?',
        [resp.id],
      )
      expect((deleted as { affectedRows?: number }).affectedRows ?? 0).toBe(1)
    } finally {
      await purge?.end()
      for (const host of hosts) {
        await AppDataSource.query(`DROP USER IF EXISTS '${CONSENT_PURGE_DB_USER}'@'${host}'`)
      }
    }
  })

  it('covers adult DOB self-sign, optional signature skip, missing served record, and malformed signatureSeen', async () => {
    const txKey = `edge_${generateSlug().slice(0, 8)}`
    await publishDoc(txKey, 'treatment')
    const form = await publishSignatureForm([txKey])
    expect(form.status).toBe(200)

    // Adult patient (age >= 18) may self-sign.
    const adultYear = new Date().getUTCFullYear() - 30
    const adultPatient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: captureId,
        givenName: 'Adult',
        familyName: 'Signer',
        dateOfBirth: `${adultYear}-01-15`,
        deactivatedAt: null,
      }),
    )
    const adultOpen = await openGuestItem(form.slug, { patientId: adultPatient.id })
    // Second GET hits the idempotent existing ConsentServed branch.
    const repeatGet = await adultOpen.guest.get(`/guest/items/${adultOpen.itemId}`)
    expect(repeatGet.status).toBe(200)
    // Malformed signatureSeen (array instead of map) returns 409.
    const badSeen = await adultOpen.guest.post(`/guest/items/${adultOpen.itemId}/submit`).send({
      answers: {
        patient_name: 'Adult Signer',
        sig: { typedName: 'Adult Signer', accepted: true, proxy: null },
      },
      signatureSeen: ['bad'],
    })
    expect(badSeen.status).toBe(409)
    // Valid self-sign with matching namePath sets nameEdited=false.
    const adultSubmit = await adultOpen.guest
      .post(`/guest/items/${adultOpen.itemId}/submit`)
      .set('User-Agent', 'Mozilla/5.0 Firefox/128.0')
      .send({
        answers: {
          patient_name: 'Adult Signer',
          sig: { typedName: 'Adult Signer', accepted: true, proxy: null },
        },
        signatureSeen: adultOpen.seen,
      })
    expect(adultSubmit.status).toBe(200)
    const adultResp = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: adultOpen.itemId,
    })
    const adultAtt = await AppDataSource.getRepository(QuestionnaireAttestation).findOneByOrFail({
      workflowResponseId: adultResp.id,
      questionId: 'sig',
    })
    expect(adultAtt.nameEdited).toBe(false)
    expect(adultAtt.deviceClass).toBe('remote/firefox')

    // Submitting without first calling GET /guest/items/:itemId fails because no ConsentServed row exists.
    const unservedCreated = await agent
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: form.slug })
      .expect(201)
    const unservedGuest = request.agent(makeTestApp(() => undefined))
    await unservedGuest
      .post('/guest/claim')
      .set('X-Forwarded-For', nextForwardedFor())
      .send({ token: unservedCreated.body.grantToken })
      .expect(200)
    const unservedPacket = await unservedGuest.get('/guest/packet').expect(200)
    const unservedItemId = unservedPacket.body.items[0].id as number
    const missingServed = await unservedGuest.post(`/guest/items/${unservedItemId}/submit`).send({
      answers: {
        patient_name: 'Unserved Signer',
        sig: { typedName: 'Unserved Signer', accepted: true, proxy: null },
      },
      signatureSeen: adultOpen.seen,
    })
    expect(missingServed.status).toBe(409)

    // Optional signature question omitted from answers records zero attestations cleanly.
    const optionalSchema = signatureFormSchema([txKey])
    ;(optionalSchema.questions[1] as Record<string, unknown>).required = false
    const optionalForm = await publishSignatureForm([txKey], { schema: optionalSchema })
    expect(optionalForm.status).toBe(200)
    const optOpen = await openGuestItem(optionalForm.slug)
    const optSubmit = await optOpen.guest.post(`/guest/items/${optOpen.itemId}/submit`).send({
      answers: { patient_name: 'No Sig Needed' },
      signatureSeen: optOpen.seen,
    })
    expect(optSubmit.status).toBe(200)
    const optResp = await AppDataSource.getRepository(WorkflowResponse).findOneByOrFail({
      workflowAssignmentItemId: optOpen.itemId,
    })
    const optAtts = await AppDataSource.getRepository(QuestionnaireAttestation).find({
      where: { workflowResponseId: optResp.id },
    })
    expect(optAtts).toHaveLength(0)

    // Pure helper branches for coverage completeness.
    expect(signatureQuestions(null)).toEqual([])
    expect(deviceClass('Mozilla/5.0 Edg/120.0', true)).toBe('kiosk/edge')
    expect(deviceClass('Chrome/120.0', false)).toBe('remote/chrome')
    expect(deviceClass('Safari/17.0', false)).toBe('remote/safari')
    expect(deviceClass(null, false)).toBe('remote/other')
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
        verifiedAt: null,
        kiosk: false,
        isTest: true,
        verified: true,
      }),
    ).toEqual({ method: 'test', verifiedAt: null })
    expect(() =>
      verificationSnapshot({
        policy: 'email_otp',
        verifiedAt: null,
        kiosk: false,
        isTest: false,
        verified: true,
      }),
    ).toThrow(/Verification required/)
    expect(() =>
      assertSignaturePhi({ questions: [{ id: 's', type: 'signature' }] }, false),
    ).toThrow(/requires a PHI form/)
  })
})
