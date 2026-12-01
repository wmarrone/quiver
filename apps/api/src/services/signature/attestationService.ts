import { type DataSource, type EntityManager } from 'typeorm'
import {
  ATTESTATION_STATEMENT_VERSION,
  canSignRestrictedConsent,
  generateSlug,
  isConsentSignatureType,
  isRestrictedConsentType,
  isSignatureQuestion,
  isUnder18,
  proxySatisfiesMinor,
  signatureAttestSchema,
  signatureRequiresPhiIssue,
  type QuestionnaireSchema,
  type SignatureAttest,
  type SignatureConsentEntry,
  type SignatureQuestion,
} from '@quiver/types'
import { CdrPatient } from '../../entities/CdrPatient'
import { ConsentServed } from '../../entities/ConsentServed'
import { QuestionnaireAttestation } from '../../entities/QuestionnaireAttestation'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { latestPublishedVersion, resolveOpenVersion } from '../consent/consentDocumentService'

type RepoSource = DataSource | EntityManager

export class SignatureRuleError extends Error {
  constructor(
    readonly status: number,
    readonly problem: 'consent-version-changed' | 'validation' | 'forbidden' | 'conflict',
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

async function isKnownMinor(
  dataSource: RepoSource,
  orgId: number,
  patientId: number | null,
  todayUtc: string,
): Promise<boolean> {
  if (patientId == null) return false
  const patient = await dataSource.getRepository(CdrPatient).findOne({
    where: { id: patientId, orgId },
  })
  if (patient?.dateOfBirth == null) return false
  return isUnder18(patient.dateOfBirth.slice(0, 10), todayUtc) === true
}

export type SignatureSubmitContext = {
  orgId: number
  schema: unknown
  responseId: number
  definitionVersion: number
  rawAnswers: Record<string, unknown>
  submittedAnswers: Record<string, unknown>
  seen: unknown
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

/**
 * Record one append-only attestation per answered signature question inside
 * the guest submit transaction. Throws SignatureRuleError to roll back submit.
 */
export async function recordSignaturesOnSubmit(
  manager: EntityManager,
  input: SignatureSubmitContext,
): Promise<string[]> {
  const questions = signatureQuestions(input.schema).filter((q) =>
    Object.hasOwn(input.submittedAnswers, q.id),
  )
  if (questions.length === 0) return []
  if (!input.verified) {
    throw new SignatureRuleError(403, 'forbidden', 'Verification required')
  }
  const snapshot = verificationSnapshot({
    policy: input.policy,
    verifiedAt: input.verifiedAt,
    kiosk: input.kiosk,
    isTest: input.isTest,
    verified: input.verified,
  })
  const minor = await isKnownMinor(
    manager,
    input.orgId,
    input.patientId,
    input.now.toISOString().slice(0, 10),
  )
  const seenByQuestion =
    input.seen != null && typeof input.seen === 'object' && !Array.isArray(input.seen)
      ? (input.seen as Record<string, unknown>)
      : {}
  const slugs: string[] = []
  const repo = manager.getRepository(QuestionnaireAttestation)
  for (const question of questions) {
    const attest = readAttest(input.rawAnswers[question.id])
    const typed = attest == null ? '' : nfcName(attest.typedName)
    if (attest == null || !attest.accepted || typed.length === 0) {
      throw new SignatureRuleError(422, 'validation', 'A typed signature is required')
    }
    if (minor && !proxySatisfiesMinor(attest.proxy)) {
      throw new SignatureRuleError(422, 'validation', 'A parent or legal guardian must sign this')
    }
    const { signed, excluded } = await signableConsents(manager, {
      orgId: input.orgId,
      question,
      responseId: input.responseId,
      seen: seenMap(seenByQuestion[question.id]),
      proxy: attest.proxy,
    })
    const prefill = input.rawAnswers[question.namePath]
    const nameEdited =
      typeof prefill === 'string' && nfcName(prefill).length > 0 && nfcName(prefill) !== typed
    const slug = generateSlug()
    await repo.save(
      repo.create({
        slug,
        workflowResponseId: input.responseId,
        questionId: question.id,
        typedName: typed,
        nameEdited,
        isProxy: attest.proxy != null,
        proxyRelationship: attest.proxy?.relationship ?? null,
        proxyAuthority: attest.proxy?.authority ?? null,
        proxyAuthorityDescription:
          attest.proxy == null ? null : nfcName(attest.proxy.authorityDescription) || null,
        attestedAt: input.now,
        definitionVersion: input.definitionVersion,
        consentVersions: signed,
        excludedDocumentKeys: excluded,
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
    slugs.push(slug)
  }
  return slugs
}

export async function staffSignatureView(
  dataSource: DataSource,
  responseId: number,
): Promise<{
  attestations: {
    slug: string
    questionId: string
    typedName: string
    nameEdited: boolean
    isProxy: boolean
    relationship: string | null
    authority: string | null
    authorityDescription: string | null
    attestedAt: string
    deviceClass: string
    verificationMethod: string
    unverified: boolean
    signedDocumentKeys: string[]
    excludedDocumentKeys: string[]
  }[]
}> {
  const rows = await dataSource.getRepository(QuestionnaireAttestation).find({
    where: { workflowResponseId: responseId },
    order: { attestedAt: 'ASC' },
  })
  return {
    attestations: rows.map((row) => ({
      slug: row.slug,
      questionId: row.questionId,
      typedName: row.typedName,
      nameEdited: row.nameEdited,
      isProxy: row.isProxy,
      relationship: row.proxyRelationship,
      authority: row.proxyAuthority,
      authorityDescription: row.proxyAuthorityDescription,
      attestedAt: row.attestedAt.toISOString(),
      deviceClass: row.deviceClass,
      verificationMethod: row.verificationMethod,
      unverified: row.verificationMethod === 'none' || row.verificationMethod === 'unverified',
      signedDocumentKeys: (row.consentVersions ?? []).map((entry) => entry.documentKey),
      excludedDocumentKeys: row.excludedDocumentKeys ?? [],
    })),
  }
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
