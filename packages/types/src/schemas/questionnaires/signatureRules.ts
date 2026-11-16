import { tryParseAnswerPath } from './answerPath.js'
import { canonicalizeJson } from './canonicalJson.js'
import {
  AUTHORITY_REQUIRED_CONSENT_TYPES,
  MINOR_PROXY_RELATIONSHIPS,
  type SignatureAttest,
} from './itemTypes/signature.js'

export function signatureAgeReferenceDate(now: Date): string {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  day.setUTCDate(day.getUTCDate() - 1)
  return day.toISOString().slice(0, 10)
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/** Feb 29 is observed on March 1 when the year is not a leap year. */
export function observedDate(isoDate: string, year: number): string {
  const month = isoDate.slice(5, 7)
  const day = isoDate.slice(8, 10)
  if (month === '02' && day === '29' && !isLeapYear(year)) return `${year}-03-01`
  return `${year}-${month}-${day}`
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** True when the 18th birthday, observed, is after the reference date. Null when the date is not a real calendar day. */
export function isUnder18(dateOfBirth: string, referenceDate: string): boolean | null {
  const match = ISO_DATE.exec(dateOfBirth)
  if (match == null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null
  }
  const eighteenth = observedDate(dateOfBirth, year + 18)
  return eighteenth > referenceDate
}

export function signatureRequiresPhiIssue(
  questions: readonly { type: string }[],
  isPhi: boolean,
): string | null {
  if (isPhi) return null
  return questions.some((question) => question.type === 'signature')
    ? 'A signature question requires a PHI form'
    : null
}

type PathQuestion = {
  id: string
  type: string
  order: number
  namePath?: string
  documentKeys?: readonly string[]
  subFields?: readonly { id: string; type: string }[]
}

function pathIsFreeText(question: PathQuestion, path: string): boolean {
  if (question.type === 'free_text' && path === question.id) return true
  if (question.type !== 'composite' || question.subFields == null) return false
  const prefix = `${question.id}.`
  if (!path.startsWith(prefix)) return false
  const subId = path.slice(prefix.length)
  return question.subFields.some((sub) => sub.id === subId && sub.type === 'free_text')
}

export function signatureSchemaIssues(questions: readonly PathQuestion[]): string[] {
  const issues: string[] = []
  const seenKeys = new Set<string>()
  for (const question of questions) {
    if (
      question.type !== 'signature' ||
      question.namePath == null ||
      question.documentKeys == null
    ) {
      continue
    }
    for (const key of question.documentKeys) {
      if (seenKeys.has(key)) issues.push('duplicate document key')
      seenKeys.add(key)
    }
    if (tryParseAnswerPath(question.namePath) == null) {
      issues.push('signature name must be an earlier text answer')
      continue
    }
    const owner = questions.find((candidate) => {
      if (candidate.type === 'free_text') return candidate.id === question.namePath
      if (candidate.type !== 'composite') return false
      return candidate.subFields?.some((sub) => `${candidate.id}.${sub.id}` === question.namePath)
    })
    if (
      owner == null ||
      owner.order >= question.order ||
      !pathIsFreeText(owner, question.namePath)
    ) {
      issues.push('signature name must be an earlier text answer')
    }
  }
  return issues
}

export type SignatureConsentEntry = {
  documentKey: string
  versionId: number
  contentHash: string
}

/** E.5a payload. Extra fields such as prefill and timestamps are not copied. */
export function signatureAnswersSubject(input: {
  answers: Record<string, unknown>
  questionnaireVersionId: number
  consents: readonly SignatureConsentEntry[]
}): { answers: unknown; consents: SignatureConsentEntry[]; questionnaireVersionId: number } {
  const consents = [...input.consents].sort((left, right) =>
    left.documentKey < right.documentKey ? -1 : left.documentKey > right.documentKey ? 1 : 0,
  )
  return {
    answers: nfcValue(input.answers),
    consents,
    questionnaireVersionId: input.questionnaireVersionId,
  }
}

export function signatureAnswersCanonical(input: {
  answers: Record<string, unknown>
  questionnaireVersionId: number
  consents: readonly SignatureConsentEntry[]
}): string {
  return canonicalizeJson(signatureAnswersSubject(input))
}

export type SignerHashFields = {
  ageReferenceDate: string | null
  attestedAt: string
  authority: string | null
  authorityDescription: string | null
  grantId: number
  isKiosk: boolean
  isProxy: boolean
  kind: 'signature' | 'ack'
  nameEdited: boolean
  relationship: string | null
  statementVersion: string
  typedName: string | null
  verificationMethod: string
  verifiedAt: string | null
}

export function signerHashCanonical(fields: SignerHashFields): string {
  return canonicalizeJson({
    ageReferenceDate: fields.ageReferenceDate,
    attestedAt: fields.attestedAt,
    authority: fields.authority,
    authorityDescription:
      fields.authorityDescription == null ? null : fields.authorityDescription.normalize('NFC'),
    grantId: fields.grantId,
    isKiosk: fields.isKiosk,
    isProxy: fields.isProxy,
    kind: fields.kind,
    nameEdited: fields.nameEdited,
    relationship: fields.relationship,
    statementVersion: fields.statementVersion,
    typedName: fields.typedName == null ? null : fields.typedName.normalize('NFC'),
    verificationMethod: fields.verificationMethod,
    verifiedAt: fields.verifiedAt,
  })
}

export function nfcValue(value: unknown): unknown {
  if (typeof value === 'string') return value.normalize('NFC')
  if (Array.isArray(value)) return value.map((entry) => nfcValue(entry))
  if (value != null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) out[key] = nfcValue(entry)
    return out
  }
  return value
}

export function canSignRestrictedConsent(proxy: SignatureAttest['proxy']): boolean {
  if (proxy == null) return true
  if (
    proxy.relationship != null &&
    (MINOR_PROXY_RELATIONSHIPS as readonly string[]).includes(proxy.relationship)
  ) {
    return true
  }
  return proxy.authority != null
}

export function isRestrictedConsentType(consentType: string): boolean {
  return (AUTHORITY_REQUIRED_CONSENT_TYPES as readonly string[]).includes(consentType)
}

export function proxySatisfiesMinor(proxy: SignatureAttest['proxy']): boolean {
  return (
    proxy?.relationship != null &&
    (MINOR_PROXY_RELATIONSHIPS as readonly string[]).includes(proxy.relationship)
  )
}
