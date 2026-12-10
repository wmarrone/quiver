import { z } from 'zod'

export const REQUIRED_IMPORTED_CONSENT_KEYS = [
  'npp_receipt',
  'evaluation_treatment',
  'financial_agreement',
  'release_of_information',
] as const

export const OPTIONAL_IMPORTED_CONSENT_KEYS = [
  'marketing_communication',
  'photo_video_release',
] as const

export const IMPORTED_CONSENT_KEYS = [
  ...REQUIRED_IMPORTED_CONSENT_KEYS,
  ...OPTIONAL_IMPORTED_CONSENT_KEYS,
] as const

export type RequiredImportedConsentKey = (typeof REQUIRED_IMPORTED_CONSENT_KEYS)[number]
export type OptionalImportedConsentKey = (typeof OPTIONAL_IMPORTED_CONSENT_KEYS)[number]
export type ImportedConsentKey = (typeof IMPORTED_CONSENT_KEYS)[number]

export const IMPORTED_CONSENT_LABELS: Readonly<Record<ImportedConsentKey, string>> = Object.freeze({
  npp_receipt: 'HIPAA Privacy Notice',
  evaluation_treatment: 'Consent to Evaluation & Treatment',
  financial_agreement: 'Financial Agreement',
  release_of_information: 'Release of Information',
  marketing_communication: 'Marketing Communication',
  photo_video_release: 'Photo & Video Release',
})

const REQUIRED_CONSENT_SET = new Set<string>(REQUIRED_IMPORTED_CONSENT_KEYS)
const OPTIONAL_CONSENT_SET = new Set<string>(OPTIONAL_IMPORTED_CONSENT_KEYS)

export function isRequiredImportedConsentKey(value: string): value is RequiredImportedConsentKey {
  return REQUIRED_CONSENT_SET.has(value)
}

export function isOptionalImportedConsentKey(value: string): value is OptionalImportedConsentKey {
  return OPTIONAL_CONSENT_SET.has(value)
}

export const IMPORTED_CONSENT_STATUSES = ['agreed', 'declined', 'unknown'] as const
export type ImportedConsentStatus = (typeof IMPORTED_CONSENT_STATUSES)[number]

/** Exact staff display strings for unknown consent status (FLO45P-3). */
export const REQUIRED_CONSENT_UNKNOWN_LABEL = 'Not recorded in Suno'
export const OPTIONAL_CONSENT_UNKNOWN_LABEL = 'Not recorded: treated as opted out'

export type ResolvedOptionalConsentDecision = {
  status: ImportedConsentStatus
  effectiveDecision: 'agreed' | 'declined'
  optedOutByDefault: boolean
}

export type ResolvedRequiredConsentDecision = {
  status: ImportedConsentStatus
  effectiveDecision: 'agreed' | 'declined' | null
  optedOutByDefault: false
}

function normalizeConsentStatus(rawStatus: string | null | undefined): ImportedConsentStatus {
  if (rawStatus == null) return 'unknown'
  const normalized = rawStatus.trim().toLowerCase()
  if (normalized === 'agreed') return 'agreed'
  if (normalized === 'declined') return 'declined'
  return 'unknown'
}

/**
 * Resolve an optional imported consent (marketing or photo/video).
 * Any unknown or blank value defaults to opted out (`declined`, `optedOutByDefault: true`)
 * per FLO45-5 and Decision 12.
 */
export function resolveOptionalConsentDecision(
  rawStatus: string | null | undefined,
): ResolvedOptionalConsentDecision {
  const status = normalizeConsentStatus(rawStatus)
  if (status === 'agreed') {
    return { status: 'agreed', effectiveDecision: 'agreed', optedOutByDefault: false }
  }
  if (status === 'declined') {
    return { status: 'declined', effectiveDecision: 'declined', optedOutByDefault: false }
  }
  return { status: 'unknown', effectiveDecision: 'declined', optedOutByDefault: true }
}

/**
 * Resolve a required imported consent (first 4 consents).
 * Unknown or blank never guesses an agreed or declined decision (`effectiveDecision: null`)
 * per FLO45P-3.
 */
export function resolveRequiredConsentDecision(
  rawStatus: string | null | undefined,
): ResolvedRequiredConsentDecision {
  const status = normalizeConsentStatus(rawStatus)
  if (status === 'agreed') {
    return { status: 'agreed', effectiveDecision: 'agreed', optedOutByDefault: false }
  }
  if (status === 'declined') {
    return { status: 'declined', effectiveDecision: 'declined', optedOutByDefault: false }
  }
  return { status: 'unknown', effectiveDecision: null, optedOutByDefault: false }
}

const importedConsentMetadataFields = {
  signerName: z.string().nullable(),
  proxyRelationship: z.string().nullable(),
  signedDate: z.string().nullable(),
  source: z.literal('suno'),
  sourceFormId: z.string().min(1),
  wordingText: z.string().nullable(),
} as const

export const importedRequiredConsentRecordSchema = z
  .object({
    consentKey: z.enum(REQUIRED_IMPORTED_CONSENT_KEYS),
    status: z.enum(IMPORTED_CONSENT_STATUSES),
    effectiveDecision: z.enum(['agreed', 'declined']).nullable(),
    optedOutByDefault: z.literal(false),
    ...importedConsentMetadataFields,
  })
  .strict()
  .superRefine((record, ctx) => {
    const expected = record.status === 'unknown' ? null : record.status
    if (record.effectiveDecision !== expected) {
      ctx.addIssue({
        code: 'custom',
        message: 'Required consent effectiveDecision must match status (or null when unknown)',
        path: ['effectiveDecision'],
      })
    }
  })

export const importedOptionalConsentRecordSchema = z
  .object({
    consentKey: z.enum(OPTIONAL_IMPORTED_CONSENT_KEYS),
    status: z.enum(IMPORTED_CONSENT_STATUSES),
    effectiveDecision: z.enum(['agreed', 'declined']),
    optedOutByDefault: z.boolean(),
    ...importedConsentMetadataFields,
  })
  .strict()
  .superRefine((record, ctx) => {
    if (record.status === 'unknown') {
      if (record.effectiveDecision !== 'declined') {
        ctx.addIssue({
          code: 'custom',
          message: 'Unknown optional consent must default effectiveDecision to declined',
          path: ['effectiveDecision'],
        })
      }
      if (!record.optedOutByDefault) {
        ctx.addIssue({
          code: 'custom',
          message: 'Unknown optional consent must set optedOutByDefault to true',
          path: ['optedOutByDefault'],
        })
      }
      return
    }
    if (record.effectiveDecision !== record.status) {
      ctx.addIssue({
        code: 'custom',
        message: 'Known optional consent effectiveDecision must match status',
        path: ['effectiveDecision'],
      })
    }
    if (record.optedOutByDefault) {
      ctx.addIssue({
        code: 'custom',
        message: 'Known optional consent must set optedOutByDefault to false',
        path: ['optedOutByDefault'],
      })
    }
  })

export const importedConsentRecordSchema = z.union([
  importedRequiredConsentRecordSchema,
  importedOptionalConsentRecordSchema,
])

export type ImportedRequiredConsentRecord = z.infer<typeof importedRequiredConsentRecordSchema>
export type ImportedOptionalConsentRecord = z.infer<typeof importedOptionalConsentRecordSchema>
export type ImportedConsentRecord = z.infer<typeof importedConsentRecordSchema>
