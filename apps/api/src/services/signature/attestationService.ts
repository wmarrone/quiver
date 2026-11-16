import { createHash } from 'node:crypto'
import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import {
  ATTESTATION_STATEMENT_VERSION,
  canSignRestrictedConsent,
  generateSlug,
  isConsentSignatureType,
  isRestrictedConsentType,
  isSignatureQuestion,
  isUnder18,
  nfcValue,
  proxySatisfiesMinor,
  signatureAgeReferenceDate,
  signatureAnswersCanonical,
  signatureAttestSchema,
  signatureRequiresPhiIssue,
  signerHashCanonical,
  type QuestionnaireSchema,
  type SignatureAttest,
  type SignatureConsentEntry,
  type SignatureQuestion,
  type SignerHashFields,
} from '@quiver/types'
import { AttestationReview } from '../../entities/AttestationReview'
import { CdrPatient } from '../../entities/CdrPatient'
import { ConsentServed } from '../../entities/ConsentServed'
import { QuestionnaireAttestation } from '../../entities/QuestionnaireAttestation'
import type { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { latestPublishedVersion, resolveOpenVersion } from '../consent/consentDocumentService'

type RepoSource = DataSource | EntityManager

export class SignatureRuleError extends Error {
  constructor(
    readonly status: number,
    readonly problem:
      | 'resign-required'
      | 'consent-version-changed'
      | 'validation'
      | 'forbidden'
      | 'conflict',
    message: string,
  ) {
    super(message)
    this.name = 'SignatureRuleError'
  }
}

function questionsOf(schema: unknown): QuestionnaireSchema['questions'] {
  if (schema == null || typeof schema !== 'object' || !('questions' in schema)) return []
  const questions = (schema as { questions?: unknown }).questions
  return Array.isArray(questions) ? (questions as QuestionnaireSchema['questions']) : []
}

export function signatureQuestions(schema: unknown): SignatureQuestion[] {
  return questionsOf(schema).filter(isSignatureQuestion)
}

export function assertSignaturePhi(schema: unknown, isPhi: boolean): void {
  const issue = signatureRequiresPhiIssue(questionsOf(schema), isPhi)
  if (issue != null) throw new SignatureRuleError(409, 'conflict', issue)
}

export function deviceClass(userAgent: string | null, kiosk: boolean): string {
  const channel = kiosk ? 'kiosk' : 'remote'
  const ua = (userAgent ?? '').toLowerCase()
  let family = 'other'
  if (ua.includes('edg/')) family = 'edge'
  else if (ua.includes('chrome/') || ua.includes('crios/')) family = 'chrome'
  else if (ua.includes('firefox/') || ua.includes('fxios/')) family = 'firefox'
  else if (ua.includes('safari/')) family = 'safari'
  return `${channel}/${family}`
}

export function sha256Hex(canonical: string): string {
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

function answersHash(input: {
  answers: Record<string, unknown>
  questionnaireVersionId: number
  consents: readonly SignatureConsentEntry[]
}): string {
  return sha256Hex(signatureAnswersCanonical(input))
}

function signerHash(fields: SignerHashFields): string {
  return sha256Hex(signerHashCanonical(fields))
}

export function verificationSnapshot(input: {
  policy: string
  verifiedAt: Date | null
  kiosk: boolean
  isTest: boolean
  verified: boolean
}): { method: string; verifiedAt: Date | null } {
  if (!input.verified) return { method: 'unverified', verifiedAt: null }
  if (input.kiosk) return { method: 'kiosk', verifiedAt: input.verifiedAt }
  if (input.isTest) return { method: 'test', verifiedAt: input.verifiedAt }
  if (input.policy !== 'none' && input.verifiedAt == null) {
    throw new SignatureRuleError(403, 'forbidden', 'Verification required')
  }
  return { method: input.policy, verifiedAt: input.verifiedAt }
}

function readAttest(raw: unknown): SignatureAttest | null {
  const parsed = signatureAttestSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

function nfcName(value: string): string {
  return value.normalize('NFC').trim()
}

export async function assertSignatureCatalogPublishable(
  dataSource: DataSource,
  schema: unknown,
): Promise<void> {
  for (const question of signatureQuestions(schema)) {
    for (const key of question.documentKeys) {
      const version = await latestPublishedVersion(dataSource, null, key)
      if (version == null || !isConsentSignatureType(version.consentType)) {
        throw new SignatureRuleError(
          409,
          'conflict',
          'Signature item must reference a published signature document',
        )
      }
    }
  }
}

export type SignaturePresentation = {
  title: string
  summary: string
  body: string
  versionNumber: number
  contentHash: string
}

export async function presentSignatures(
  dataSource: DataSource,
  input: {
    orgId: number
    schema: unknown
    response: WorkflowResponse | null
    recordServed: boolean
  },
): Promise<Record<string, Record<string, SignaturePresentation>>> {
  const out: Record<string, Record<string, SignaturePresentation>> = {}
  for (const question of signatureQuestions(input.schema)) {
    const docs: Record<string, SignaturePresentation> = {}
    for (const key of question.documentKeys) {
      const version = await resolveOpenVersion(dataSource, input.orgId, key)
      if (input.recordServed && input.response != null && input.response.status === 'in_progress') {
        const existing = await dataSource.getRepository(ConsentServed).findOne({
          where: {
            workflowResponseId: input.response.id,
            questionId: question.id,
            consentDocumentVersionId: version.id,
          },
        })
        if (existing == null) {
          await dataSource.getRepository(ConsentServed).save(
            dataSource.getRepository(ConsentServed).create({
              workflowResponseId: input.response.id,
              questionId: question.id,
              consentDocumentVersionId: version.id,
              contentHash: version.contentHash,
              servedAt: new Date(),
            }),
          )
        }
      }
      docs[key] = {
        title: version.title,
        summary: version.summary,
        body: version.body,
        versionNumber: version.versionNumber,
        contentHash: version.contentHash,
      }
    }
    out[question.id] = docs
  }
  return out
}

type Seen = { version: number; contentHash: string }

function seenMap(raw: unknown): Record<string, Seen> {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, Seen> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value == null || typeof value !== 'object') continue
    const version = (value as { version?: unknown }).version
    const contentHash = (value as { contentHash?: unknown }).contentHash
    if (typeof version === 'number' && typeof contentHash === 'string') {
      out[key] = { version, contentHash }
    }
  }
  return out
}

async function signableConsents(
  dataSource: RepoSource,
  input: {
    orgId: number
    question: SignatureQuestion
    responseId: number
    seen: Record<string, Seen>
    proxy: SignatureAttest['proxy']
    requireServed: boolean
  },
): Promise<{ signed: SignatureConsentEntry[]; excluded: string[] }> {
  const signed: SignatureConsentEntry[] = []
  const excluded: string[] = []
  for (const key of input.question.documentKeys) {
    const version = await resolveOpenVersion(dataSource, input.orgId, key)
    const seen = input.seen[key]
    if (
      seen == null ||
      seen.version !== version.versionNumber ||
      seen.contentHash !== version.contentHash
    ) {
      throw new SignatureRuleError(409, 'consent-version-changed', 'Consent text changed')
    }
    if (input.requireServed) {
      const served = await dataSource.getRepository(ConsentServed).findOne({
        where: {
          workflowResponseId: input.responseId,
          questionId: input.question.id,
          consentDocumentVersionId: version.id,
          contentHash: version.contentHash,
        },
      })
      if (served == null) {
        throw new SignatureRuleError(409, 'consent-version-changed', 'Consent text changed')
      }
    }
    if (isRestrictedConsentType(version.consentType) && !canSignRestrictedConsent(input.proxy)) {
      excluded.push(key)
      continue
    }
    signed.push({
      documentKey: key,
      versionId: version.id,
      contentHash: version.contentHash,
    })
  }
  return { signed, excluded }
}

function sameNameAsPatient(
  answers: Record<string, unknown>,
  namePath: string,
  attest: SignatureAttest,
): boolean {
  if (attest.proxy == null) return false
  const prefill = answers[namePath]
  return (
    typeof prefill === 'string' &&
    nfcName(prefill).length > 0 &&
    nfcName(prefill) === nfcName(attest.typedName)
  )
}

async function signerAge(
  dataSource: RepoSource,
  orgId: number,
  patientId: number | null,
  reference: string,
): Promise<'minor' | 'adult' | 'unknown'> {
  const dob = await patientDob(dataSource, orgId, patientId)
  if (dob == null) return 'unknown'
  const under = isUnder18(dob.slice(0, 10), reference)
  if (under == null) return 'unknown'
  return under ? 'minor' : 'adult'
}

async function patientDob(
  dataSource: RepoSource,
  orgId: number,
  patientId: number | null,
): Promise<string | null> {
  if (patientId == null) return null
  const patient = await dataSource.getRepository(CdrPatient).findOne({
    where: { id: patientId, orgId },
  })
  return patient?.dateOfBirth ?? null
}

function latestOf(rows: QuestionnaireAttestation[]): QuestionnaireAttestation | null {
  return rows.reduce<QuestionnaireAttestation | null>((best, row) => {
    if (
      best == null ||
      row.attestedAt > best.attestedAt ||
      (row.attestedAt.getTime() === best.attestedAt.getTime() && row.id > best.id)
    ) {
      return row
    }
    return best
  }, null)
}

async function recordSignatureReviews(
  manager: EntityManager,
  input: {
    responseId: number
    questionId: string
    attest: SignatureAttest | null
    excluded: readonly string[]
    now: Date
  },
): Promise<void> {
  if (input.attest?.proxy != null) {
    await ensureReview(manager, {
      responseId: input.responseId,
      questionId: input.questionId,
      documentKey: null,
      reason: 'verify_authority',
      now: input.now,
    })
  }
  for (const key of input.excluded) {
    await ensureReview(manager, {
      responseId: input.responseId,
      questionId: input.questionId,
      documentKey: key,
      reason: 'obtain_at_visit',
      now: input.now,
    })
  }
}

async function ensureReview(
  manager: EntityManager,
  input: {
    responseId: number
    questionId: string
    documentKey: string | null
    reason: AttestationReview['reason']
    now: Date
  },
): Promise<void> {
  const existing = await manager.getRepository(AttestationReview).findOne({
    where: {
      workflowResponseId: input.responseId,
      questionId: input.questionId,
      reason: input.reason,
      documentKey: input.documentKey == null ? IsNull() : input.documentKey,
    },
  })
  if (existing != null) return
  await manager.getRepository(AttestationReview).save(
    manager.getRepository(AttestationReview).create({
      slug: generateSlug(),
      workflowResponseId: input.responseId,
      questionId: input.questionId,
      documentKey: input.documentKey,
      reason: input.reason,
      status: 'open',
      resolvedByUserId: null,
      resolvedAt: null,
      createdAt: input.now,
    }),
  )
}

export type AttestContext = {
  orgId: number
  schema: unknown
  responseId: number
  definitionVersion: number
  answers: Record<string, unknown>
  rawAnswers: Record<string, unknown>
  seen: unknown
  proxyByQuestion: Record<string, SignatureAttest>
  patientId: number | null
  grantId: number
  policy: string
  verifiedAt: Date | null
  kiosk: boolean
  isTest: boolean
  verified: boolean
  deliveryApp: string | null
  ip: string | null
  userAgent: string | null
  now: Date
}

function signerFields(input: {
  kind: 'signature' | 'ack'
  attest: SignatureAttest | null
  nameEdited: boolean
  snapshot: { method: string; verifiedAt: Date | null }
  attestedAt: Date
  grantId: number
  ageReferenceDate: string | null
  kiosk: boolean
}): SignerHashFields {
  return {
    ageReferenceDate: input.ageReferenceDate,
    attestedAt: input.attestedAt.toISOString(),
    authority: input.attest?.proxy?.authority ?? null,
    authorityDescription: input.attest?.proxy?.authorityDescription ?? null,
    grantId: input.grantId,
    isKiosk: input.kiosk,
    isProxy: input.attest?.proxy != null,
    kind: input.kind,
    nameEdited: input.nameEdited,
    relationship: input.attest?.proxy?.relationship ?? null,
    statementVersion: ATTESTATION_STATEMENT_VERSION,
    typedName: input.attest == null ? null : nfcName(input.attest.typedName),
    verificationMethod: input.snapshot.method,
    verifiedAt: input.snapshot.verifiedAt?.toISOString() ?? null,
  }
}

export async function insertSignatureAttestations(
  manager: EntityManager,
  input: AttestContext,
): Promise<string[]> {
  const reference = signatureAgeReferenceDate(input.now)
  const age = await signerAge(manager, input.orgId, input.patientId, reference)
  const minor = age === 'minor'
  const storedAnswers = nfcValue(input.answers) as Record<string, unknown>
  const slugs: string[] = []
  const snapshot = verificationSnapshot({
    policy: input.policy,
    verifiedAt: input.verifiedAt,
    kiosk: input.kiosk,
    isTest: input.isTest,
    verified: input.verified,
  })
  for (const question of signatureQuestions(input.schema)) {
    const attest = input.proxyByQuestion[question.id]
    if (attest == null || attest.accepted !== true || nfcName(attest.typedName).length === 0) {
      if (question.required) {
        throw new SignatureRuleError(422, 'validation', 'This question is required')
      }
      continue
    }
    if (minor && !proxySatisfiesMinor(attest.proxy)) {
      throw new SignatureRuleError(422, 'validation', 'This question is required')
    }
    const { signed } = await signableConsents(manager, {
      orgId: input.orgId,
      question,
      responseId: input.responseId,
      seen: seenMap(input.seen),
      proxy: attest.proxy,
      requireServed: true,
    })
    if (sameNameAsPatient(storedAnswers, question.namePath, attest)) {
      throw new SignatureRuleError(422, 'validation', "Type the signer's own name")
    }
    if (signed.length === 0) continue
    const prefill = storedAnswers[question.namePath]
    const nameEdited = typeof prefill === 'string' && nfcName(prefill) !== nfcName(attest.typedName)
    const hash = answersHash({
      answers: storedAnswers,
      questionnaireVersionId: input.definitionVersion,
      consents: signed,
    })
    const fields = signerFields({
      kind: 'signature',
      attest,
      nameEdited,
      snapshot,
      attestedAt: input.now,
      grantId: input.grantId,
      ageReferenceDate: reference,
      kiosk: input.kiosk,
    })
    const existingCount = await manager.getRepository(QuestionnaireAttestation).count({
      where: { workflowResponseId: input.responseId, kind: 'signature' },
    })
    if (existingCount >= 50) {
      throw new SignatureRuleError(429, 'conflict', 'Too many signatures')
    }
    const existing = await manager.getRepository(QuestionnaireAttestation).find({
      where: { workflowResponseId: input.responseId, questionId: question.id, kind: 'signature' },
    })
    const latest = latestOf(existing)
    if (
      latest != null &&
      latest.answersHash === hash &&
      latest.typedName === fields.typedName &&
      latest.isProxy === fields.isProxy &&
      latest.proxyRelationship === fields.relationship &&
      latest.proxyAuthority === fields.authority &&
      latest.proxyAuthorityDescription === fields.authorityDescription
    ) {
      slugs.push(latest.slug)
      continue
    }
    const row = await manager.getRepository(QuestionnaireAttestation).save(
      manager.getRepository(QuestionnaireAttestation).create({
        slug: generateSlug(),
        workflowResponseId: input.responseId,
        questionId: question.id,
        kind: 'signature',
        typedName: fields.typedName,
        nameEdited,
        isProxy: fields.isProxy,
        proxyRelationship: fields.relationship,
        proxyAuthority: fields.authority,
        proxyAuthorityDescription: fields.authorityDescription,
        attestedAt: input.now,
        ageReferenceDate: reference,
        definitionVersion: input.definitionVersion,
        consentVersions: signed,
        answersHash: hash,
        signerHash: signerHash(fields),
        statementVersion: ATTESTATION_STATEMENT_VERSION,
        deliveryApp: input.deliveryApp,
        isKiosk: input.kiosk,
        ip: input.ip,
        deviceClass: deviceClass(input.userAgent, input.kiosk),
        userAgent: input.userAgent == null ? null : input.userAgent.slice(0, 512),
        guestGrantId: input.grantId,
        verificationMethod: snapshot.method,
        verifiedAt: snapshot.verifiedAt,
      }),
    )
    slugs.push(row.slug)
  }
  return slugs
}

export async function assertSignaturesMatchSubmit(
  manager: EntityManager,
  input: AttestContext,
): Promise<void> {
  const reference = signatureAgeReferenceDate(input.now)
  const age = await signerAge(manager, input.orgId, input.patientId, reference)
  const storedAnswers = nfcValue(input.answers) as Record<string, unknown>
  for (const question of signatureQuestions(input.schema)) {
    const attest = input.proxyByQuestion[question.id] ?? null
    const complete =
      attest != null && attest.accepted === true && nfcName(attest.typedName).length > 0
    if (!complete) {
      if (question.required) {
        throw new SignatureRuleError(422, 'validation', 'This question is required')
      }
      continue
    }
    if (age === 'minor' && !proxySatisfiesMinor(attest.proxy)) {
      throw new SignatureRuleError(422, 'validation', 'This question is required')
    }
    if (sameNameAsPatient(storedAnswers, question.namePath, attest)) {
      throw new SignatureRuleError(422, 'validation', "Type the signer's own name")
    }
    const { signed, excluded } = await signableConsents(manager, {
      orgId: input.orgId,
      question,
      responseId: input.responseId,
      seen: seenMap(input.seen),
      proxy: attest?.proxy ?? null,
      requireServed: true,
    })
    await recordSignatureReviews(manager, {
      responseId: input.responseId,
      questionId: question.id,
      attest,
      excluded,
      now: input.now,
    })
    if (signed.length === 0) continue
    const hash = answersHash({
      answers: storedAnswers,
      questionnaireVersionId: input.definitionVersion,
      consents: signed,
    })
    const rows = await manager.getRepository(QuestionnaireAttestation).find({
      where: { workflowResponseId: input.responseId, questionId: question.id, kind: 'signature' },
    })
    const latest = latestOf(rows)
    if (latest == null) throw new SignatureRuleError(422, 'validation', 'This question is required')
    if (
      latest.answersHash !== hash ||
      latest.typedName !== nfcName(attest.typedName) ||
      latest.isProxy !== (attest.proxy != null) ||
      latest.proxyRelationship !== (attest.proxy?.relationship ?? null) ||
      latest.proxyAuthority !== (attest.proxy?.authority ?? null) ||
      latest.proxyAuthorityDescription !== (attest.proxy?.authorityDescription ?? null)
    ) {
      throw new SignatureRuleError(409, 'resign-required', 're-sign required')
    }
  }
  if (age === 'unknown') {
    for (const question of signatureQuestions(input.schema)) {
      await ensureReview(manager, {
        responseId: input.responseId,
        questionId: question.id,
        documentKey: null,
        reason: 'age_unknown',
        now: input.now,
      })
    }
  }
}

export async function writeAckAttestations(
  manager: EntityManager,
  input: AttestContext & { agreedQuestionIds: readonly string[] },
): Promise<void> {
  if (input.agreedQuestionIds.length === 0) return
  const snapshot = verificationSnapshot({
    policy: input.policy,
    verifiedAt: input.verifiedAt,
    kiosk: input.kiosk,
    isTest: input.isTest,
    verified: input.verified,
  })
  const storedAnswers = nfcValue(input.answers) as Record<string, unknown>
  const reference = signatureAgeReferenceDate(input.now)
  for (const questionId of input.agreedQuestionIds) {
    const hash = answersHash({
      answers: storedAnswers,
      questionnaireVersionId: input.definitionVersion,
      consents: [],
    })
    const fields = signerFields({
      kind: 'ack',
      attest: null,
      nameEdited: false,
      snapshot,
      attestedAt: input.now,
      grantId: input.grantId,
      ageReferenceDate: reference,
      kiosk: input.kiosk,
    })
    await manager.getRepository(QuestionnaireAttestation).save(
      manager.getRepository(QuestionnaireAttestation).create({
        slug: generateSlug(),
        workflowResponseId: input.responseId,
        questionId,
        kind: 'ack',
        typedName: null,
        nameEdited: false,
        isProxy: false,
        proxyRelationship: null,
        proxyAuthority: null,
        proxyAuthorityDescription: null,
        attestedAt: input.now,
        ageReferenceDate: reference,
        definitionVersion: input.definitionVersion,
        consentVersions: [],
        answersHash: hash,
        signerHash: signerHash(fields),
        statementVersion: ATTESTATION_STATEMENT_VERSION,
        deliveryApp: input.deliveryApp,
        isKiosk: input.kiosk,
        ip: input.ip,
        deviceClass: deviceClass(input.userAgent, input.kiosk),
        userAgent: input.userAgent == null ? null : input.userAgent.slice(0, 512),
        guestGrantId: input.grantId,
        verificationMethod: snapshot.method,
        verifiedAt: snapshot.verifiedAt,
      }),
    )
  }
}

function signerColumnsMatch(row: QuestionnaireAttestation): boolean {
  return (
    signerHash({
      ageReferenceDate: row.ageReferenceDate,
      attestedAt: row.attestedAt.toISOString(),
      authority: row.proxyAuthority,
      authorityDescription: row.proxyAuthorityDescription,
      grantId: row.guestGrantId,
      isKiosk: row.isKiosk,
      isProxy: row.isProxy,
      kind: row.kind,
      nameEdited: row.nameEdited,
      relationship: row.proxyRelationship,
      statementVersion: row.statementVersion,
      typedName: row.typedName,
      verificationMethod: row.verificationMethod,
      verifiedAt: row.verifiedAt?.toISOString() ?? null,
    }) === row.signerHash
  )
}

export function hashesMatch(
  row: QuestionnaireAttestation,
  answers: Record<string, unknown>,
): boolean {
  const answersOk =
    sha256Hex(
      signatureAnswersCanonical({
        answers,
        questionnaireVersionId: row.definitionVersion,
        consents: row.consentVersions,
      }),
    ) === row.answersHash
  return answersOk && signerColumnsMatch(row)
}

/** A replaced signature is history. Its answers hash is not compared with the current answers. */
export function attestationMismatch(
  row: QuestionnaireAttestation,
  answers: Record<string, unknown>,
  latestSignatureIds: ReadonlySet<number>,
): boolean {
  if (row.kind === 'signature' && !latestSignatureIds.has(row.id)) return !signerColumnsMatch(row)
  return !hashesMatch(row, answers)
}

export async function staffSignatureView(
  dataSource: DataSource,
  responseId: number,
  answers: Record<string, unknown>,
): Promise<{
  attestations: {
    slug: string
    questionId: string
    kind: string
    typedName: string | null
    isProxy: boolean
    relationship: string | null
    authority: string | null
    authorityDescription: string | null
    attestedAt: string
    deviceClass: string
    mismatch: boolean
  }[]
  reviews: {
    slug: string
    questionId: string
    documentKey: string | null
    reason: string
    status: string
  }[]
}> {
  const rows = await dataSource.getRepository(QuestionnaireAttestation).find({
    where: { workflowResponseId: responseId },
    order: { attestedAt: 'ASC' },
  })
  const latestSignatureIds = new Set<number>()
  const latestByQuestion = new Map<string, QuestionnaireAttestation>()
  for (const row of rows) {
    if (row.kind !== 'signature') continue
    const current = latestByQuestion.get(row.questionId)
    const latest = current == null ? row : latestOf([current, row])
    if (latest != null) latestByQuestion.set(row.questionId, latest)
  }
  for (const row of latestByQuestion.values()) latestSignatureIds.add(row.id)
  const reviews = await dataSource.getRepository(AttestationReview).find({
    where: { workflowResponseId: responseId },
  })
  return {
    attestations: rows.map((row) => ({
      slug: row.slug,
      questionId: row.questionId,
      kind: row.kind,
      typedName: row.typedName,
      isProxy: row.isProxy,
      relationship: row.proxyRelationship,
      authority: row.proxyAuthority,
      authorityDescription: row.proxyAuthorityDescription,
      attestedAt: row.attestedAt.toISOString(),
      deviceClass: row.deviceClass,
      mismatch: attestationMismatch(row, answers, latestSignatureIds),
    })),
    reviews: reviews.map((review) => ({
      slug: review.slug,
      questionId: review.questionId,
      documentKey: review.documentKey,
      reason: review.reason,
      status: review.status,
    })),
  }
}

export async function resolveAttestationReview(
  dataSource: DataSource,
  input: { slug: string; ownerOrgId: number; userId: number; status: 'verified' | 'not_verified' },
): Promise<AttestationReview> {
  return dataSource.transaction(async (manager) => {
    const review = await manager
      .getRepository(AttestationReview)
      .createQueryBuilder('review')
      .setLock('pessimistic_write')
      .where('review.slug = :slug', { slug: input.slug })
      .getOne()
    if (review == null) throw new SignatureRuleError(404, 'conflict', 'Review not found')
    const response = await manager.getRepository(WorkflowResponse).findOne({
      where: { id: review.workflowResponseId },
      relations: { workflowAssignmentItem: { workflowAssignment: true } },
    })
    const orgId = response?.workflowAssignmentItem?.workflowAssignment?.ownerOrgId
    if (response == null || orgId !== input.ownerOrgId) {
      throw new SignatureRuleError(404, 'conflict', 'Review not found')
    }
    if (review.status !== 'open')
      throw new SignatureRuleError(409, 'conflict', 'Review is not open')
    review.status = input.status
    review.resolvedByUserId = input.userId
    review.resolvedAt = new Date()
    return manager.getRepository(AttestationReview).save(review)
  })
}

export async function responseHasAttestation(
  dataSource: DataSource,
  responseId: number,
): Promise<boolean> {
  const row = await dataSource.getRepository(QuestionnaireAttestation).findOne({
    where: { workflowResponseId: responseId },
  })
  return row != null
}

export function attestByQuestion(
  rawAnswers: Record<string, unknown>,
  schema: unknown,
): Record<string, SignatureAttest> {
  const out: Record<string, SignatureAttest> = {}
  for (const question of signatureQuestions(schema)) {
    const parsed = readAttest(rawAnswers[question.id])
    if (parsed != null) out[question.id] = parsed
  }
  return out
}

export async function lockResponse(
  manager: EntityManager,
  responseId: number,
): Promise<WorkflowResponse | null> {
  return manager
    .getRepository(WorkflowResponse)
    .createQueryBuilder('response')
    .setLock('pessimistic_write')
    .where('response.id = :id', { id: responseId })
    .getOne()
}

export async function assignmentForItem(
  manager: RepoSource,
  itemId: number,
): Promise<{ item: WorkflowAssignmentItem; assignment: WorkflowAssignment } | null> {
  const item = await manager.getRepository(WorkflowAssignmentItem).findOne({
    where: { id: itemId },
    relations: { workflowAssignment: true, workflowDefinition: true },
  })
  if (item?.workflowAssignment == null) return null
  return { item, assignment: item.workflowAssignment }
}
