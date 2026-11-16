import { z } from 'zod'
import { pathForQuestionId, type AnswerPath } from '../answerPath.js'
import { answerPathField, questionBaseSchema, questionIdField } from './shared.js'

export const SIGNATURE_RELATIONSHIPS = [
  'parent_guardian',
  'court_appointed_guardian',
  'caregiver',
  'spouse_partner',
  'adult_child',
  'other',
] as const

export const SIGNATURE_AUTHORITIES = [
  'parent_guardian_of_minor',
  'court_appointed_guardian',
  'healthcare_poa',
  'other_legal_representative',
] as const

export const MINOR_PROXY_RELATIONSHIPS = ['parent_guardian', 'court_appointed_guardian'] as const

/** ROI and the financial agreement need one of the legal authorities. */
export const AUTHORITY_REQUIRED_CONSENT_TYPES = ['roi_hipaa', 'financial_agreement'] as const

const MARKUP = /[<>]|```|^\s*#/m
const HIDDEN_TEXT = /[\p{Cc}\p{Cf}\u202A-\u202E\u2066-\u2069]/u

export const ATTESTATION_STATEMENT_VERSION = '1'

export const ATTESTATION_STATEMENT =
  'By typing my name and checking this box, I am signing the documents listed here electronically, with intent to sign.'

export const definitionSchema = questionBaseSchema.extend({
  type: z.literal('signature'),
  namePath: answerPathField,
  documentKeys: z.array(questionIdField).min(1),
})

export type SignatureQuestion = z.infer<typeof definitionSchema>

const proxySchema = z
  .object({
    relationship: z.enum(SIGNATURE_RELATIONSHIPS).nullable(),
    authority: z.enum(SIGNATURE_AUTHORITIES).nullable(),
    authorityDescription: z.string().max(4000),
  })
  .strict()

export const signatureAttestSchema = z
  .object({
    typedName: z.string().max(200),
    accepted: z.boolean(),
    proxy: proxySchema.nullable().optional(),
  })
  .strict()

export type SignatureAttest = z.infer<typeof signatureAttestSchema>

function plainSignerText(raw: string, normalized: string, max: number): boolean {
  if (HIDDEN_TEXT.test(raw) || MARKUP.test(raw)) return false
  return normalized.length <= max
}

export function answerSchema(_def: SignatureQuestion): z.ZodTypeAny {
  return signatureAttestSchema.superRefine((value, ctx) => {
    const name = value.typedName.normalize('NFC').trim()
    const description = (value.proxy?.authorityDescription ?? '').normalize('NFC').trim()
    if (
      !plainSignerText(value.typedName, name, 200) ||
      !plainSignerText(value.proxy?.authorityDescription ?? '', description, 4000)
    ) {
      ctx.addIssue({ code: 'custom', message: 'Signature text must be plain text' })
    }
    if (name.length > 0 && !/\p{L}/u.test(name)) {
      ctx.addIssue({ code: 'custom', message: 'Signature text must be plain text' })
    }
    if (value.proxy != null && value.proxy.relationship == null) {
      ctx.addIssue({ code: 'custom', message: 'Select a relationship' })
    }
    if (value.proxy?.authority != null && description.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Describe the legal authority' })
    }
    if (description.length > 0 && !/\p{L}/u.test(description)) {
      ctx.addIssue({ code: 'custom', message: 'Signature text must be plain text' })
    }
  })
}

export function isEmpty(_def: SignatureQuestion, answer: unknown): boolean {
  if (answer == null || typeof answer !== 'object') return true
  return (answer as { accepted?: unknown }).accepted !== true
}

/** The response stores acceptance only. The name and proxy stay on the attestation. */
export function prune(_def: SignatureQuestion, answer: unknown): unknown {
  if (answer == null || typeof answer !== 'object') return answer
  return { accepted: (answer as { accepted?: unknown }).accepted === true }
}

export function addressablePaths(def: SignatureQuestion): readonly AnswerPath[] {
  return pathForQuestionId(def.id)
}

export function formatAnswer(_def: SignatureQuestion, answer: unknown): string {
  if (isEmpty(_def, answer)) return ''
  return 'Signed'
}

export function isSignatureQuestion(question: { type: string }): question is SignatureQuestion {
  return question.type === 'signature'
}

export function scoringIssue(_def: SignatureQuestion): string {
  return 'signature questions are not scored'
}

export function definitionIssues(def: SignatureQuestion): string[] {
  const issues: string[] = []
  const keys = new Set<string>()
  for (const key of def.documentKeys) {
    if (keys.has(key)) issues.push('duplicate document key')
    keys.add(key)
  }
  return issues
}
