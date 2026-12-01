import { tryParseAnswerPath } from './answerPath.js'
import {
  AUTHORITY_REQUIRED_CONSENT_TYPES,
  MINOR_PROXY_RELATIONSHIPS,
  type SignatureAttest,
} from './itemTypes/signature.js'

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

/** True when the 18th birthday, observed, is after the reference date. Null when invalid. */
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
  return observedDate(dateOfBirth, year + 18) > referenceDate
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
