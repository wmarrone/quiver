import { z } from 'zod'

/**
 * Arrow Care `resultsOutcome` workspace section contract and status extractor (QVR-224).
 *
 * Plugs into QVR-268's static section schema registry (`CARE_VISIT_WORKSPACE_SECTION_SCHEMAS`)
 * and status extractor registry (`CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS`).
 */

export const RESULTS_COUNSELING_OUTCOMES = [
  'proceedsToRecommendation',
  'deferred',
  'declined',
  'medicalReferral',
  'noAidsRecommended',
] as const

export type ResultsCounselingOutcome = (typeof RESULTS_COUNSELING_OUTCOMES)[number]

export const RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS = 1000

export const REFERRAL_REMOVED_REASONS = ['entered_in_error', 'clearance_received'] as const

export type ReferralRemovedReason = (typeof REFERRAL_REMOVED_REASONS)[number]

export interface ResultsOutcomeReasonOption<K extends string = string> {
  readonly code: K
  readonly label: string
  readonly requiresNote: boolean
}

export const MEDICAL_REFERRAL_REASON_OPTIONS = [
  {
    code: 'asymmetric_or_one_sided_hearing_loss',
    label: 'Asymmetric or one-sided hearing loss',
    requiresNote: false,
  },
  {
    code: 'sudden_or_rapidly_worsening_hearing',
    label: 'Sudden or rapidly worsening hearing',
    requiresNote: false,
  },
  {
    code: 'ear_pain_drainage_or_infection',
    label: 'Ear pain, drainage or infection',
    requiresNote: false,
  },
  {
    code: 'conductive_finding_air_bone_gap',
    label: 'Conductive finding (air-bone gap)',
    requiresNote: false,
  },
  {
    code: 'wax_needs_medical_removal',
    label: 'Wax that needs medical removal',
    requiresNote: false,
  },
  {
    code: 'dizziness_or_one_sided_tinnitus',
    label: 'Dizziness or one-sided tinnitus',
    requiresNote: false,
  },
  {
    code: 'other_medical_concern',
    label: 'Other medical concern',
    requiresNote: true,
  },
] as const satisfies readonly ResultsOutcomeReasonOption[]

export const NO_AIDS_RECOMMENDED_REASON_OPTIONS = [
  {
    code: 'hearing_within_normal_limits',
    label: 'Hearing within normal limits',
    requiresNote: false,
  },
  {
    code: 'too_mild_to_benefit_now',
    label: 'Too mild to benefit from hearing aids now',
    requiresNote: false,
  },
  {
    code: 'not_suited_refer_other_options',
    label: 'Not suited to hearing aids (refer for other options)',
    requiresNote: false,
  },
  {
    code: 'other',
    label: 'Other',
    requiresNote: true,
  },
] as const satisfies readonly ResultsOutcomeReasonOption[]

export const DEFERRED_REASON_OPTIONS = [
  {
    code: 'wants_time_to_think',
    label: 'Wants time to think it over',
    requiresNote: false,
  },
  {
    code: 'wants_to_include_family',
    label: 'Wants to include family',
    requiresNote: false,
  },
  {
    code: 'cost_or_coverage_questions',
    label: 'Cost or coverage questions',
    requiresNote: false,
  },
  {
    code: 'timing_will_schedule_later',
    label: 'Timing, will schedule later',
    requiresNote: false,
  },
  {
    code: 'other',
    label: 'Other',
    requiresNote: true,
  },
] as const satisfies readonly ResultsOutcomeReasonOption[]

export const DECLINED_REASON_OPTIONS = [
  {
    code: 'cost',
    label: 'Cost',
    requiresNote: false,
  },
  {
    code: 'does_not_feel_ready_or_see_need',
    label: "Doesn't feel ready or see a need",
    requiresNote: false,
  },
  {
    code: 'prefers_another_provider',
    label: 'Prefers another provider',
    requiresNote: false,
  },
  {
    code: 'other',
    label: 'Other',
    requiresNote: true,
  },
] as const satisfies readonly ResultsOutcomeReasonOption[]

export type MedicalReferralReasonCode = (typeof MEDICAL_REFERRAL_REASON_OPTIONS)[number]['code']
export type NoAidsRecommendedReasonCode =
  (typeof NO_AIDS_RECOMMENDED_REASON_OPTIONS)[number]['code']
export type DeferredReasonCode = (typeof DEFERRED_REASON_OPTIONS)[number]['code']
export type DeclinedReasonCode = (typeof DECLINED_REASON_OPTIONS)[number]['code']

export type ResultsOutcomeReasonCode =
  | MedicalReferralReasonCode
  | NoAidsRecommendedReasonCode
  | DeferredReasonCode
  | DeclinedReasonCode

export const MEDICAL_REFERRAL_REASON_CODES = [
  'asymmetric_or_one_sided_hearing_loss',
  'sudden_or_rapidly_worsening_hearing',
  'ear_pain_drainage_or_infection',
  'conductive_finding_air_bone_gap',
  'wax_needs_medical_removal',
  'dizziness_or_one_sided_tinnitus',
  'other_medical_concern',
] as const satisfies readonly MedicalReferralReasonCode[]

export const NO_AIDS_RECOMMENDED_REASON_CODES = [
  'hearing_within_normal_limits',
  'too_mild_to_benefit_now',
  'not_suited_refer_other_options',
  'other',
] as const satisfies readonly NoAidsRecommendedReasonCode[]

export const DEFERRED_REASON_CODES = [
  'wants_time_to_think',
  'wants_to_include_family',
  'cost_or_coverage_questions',
  'timing_will_schedule_later',
  'other',
] as const satisfies readonly DeferredReasonCode[]

export const DECLINED_REASON_CODES = [
  'cost',
  'does_not_feel_ready_or_see_need',
  'prefers_another_provider',
  'other',
] as const satisfies readonly DeclinedReasonCode[]

export const RESULTS_OUTCOME_REASONS_BY_OUTCOME = {
  proceedsToRecommendation: [] as readonly ResultsOutcomeReasonOption[],
  medicalReferral: MEDICAL_REFERRAL_REASON_OPTIONS,
  noAidsRecommended: NO_AIDS_RECOMMENDED_REASON_OPTIONS,
  deferred: DEFERRED_REASON_OPTIONS,
  declined: DECLINED_REASON_OPTIONS,
} as const satisfies Record<ResultsCounselingOutcome, readonly ResultsOutcomeReasonOption[]>

export function reasonCodeRequiresSummaryNote(reasonCode: string | null): boolean {
  return reasonCode === 'other' || reasonCode === 'other_medical_concern'
}

const referralRemovedReasonSchema = z.enum(REFERRAL_REMOVED_REASONS).nullable()
const summaryNoteSchema = z.string().trim().max(RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS).nullable()

const baseSectionFields = {
  schemaVersion: z.literal(1),
  summaryNote: summaryNoteSchema,
  medicalClearanceReceived: z.boolean(),
  referralRemovedReason: referralRemovedReasonSchema,
} as const

const resultsOutcomeUnionSchema = z.discriminatedUnion('outcome', [
  z
    .object({
      ...baseSectionFields,
      outcome: z.literal('proceedsToRecommendation'),
      reasonCode: z.null(),
    })
    .strict(),
  z
    .object({
      ...baseSectionFields,
      outcome: z.literal('medicalReferral'),
      reasonCode: z.enum(MEDICAL_REFERRAL_REASON_CODES),
    })
    .strict(),
  z
    .object({
      ...baseSectionFields,
      outcome: z.literal('noAidsRecommended'),
      reasonCode: z.enum(NO_AIDS_RECOMMENDED_REASON_CODES),
    })
    .strict(),
  z
    .object({
      ...baseSectionFields,
      outcome: z.literal('deferred'),
      reasonCode: z.enum(DEFERRED_REASON_CODES),
    })
    .strict(),
  z
    .object({
      ...baseSectionFields,
      outcome: z.literal('declined'),
      reasonCode: z.enum(DECLINED_REASON_CODES),
    })
    .strict(),
])

export const resultsOutcomeSectionSchema = resultsOutcomeUnionSchema.superRefine((val, ctx) => {
  if (
    reasonCodeRequiresSummaryNote(val.reasonCode) &&
    (val.summaryNote == null || val.summaryNote.length === 0)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['summaryNote'],
      message: 'Summary note is required when selecting Other or Other medical concern',
    })
  }
  if (val.outcome === 'medicalReferral') {
    if (val.medicalClearanceReceived) {
      ctx.addIssue({
        code: 'custom',
        path: ['medicalClearanceReceived'],
        message: 'medicalClearanceReceived cannot be true when outcome is medicalReferral',
      })
    }
    if (val.referralRemovedReason !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['referralRemovedReason'],
        message: 'referralRemovedReason must be null when outcome is medicalReferral',
      })
    }
  }
  if (val.referralRemovedReason === 'entered_in_error' && val.medicalClearanceReceived) {
    ctx.addIssue({
      code: 'custom',
      path: ['medicalClearanceReceived'],
      message:
        'medicalClearanceReceived cannot be true when referralRemovedReason is entered_in_error',
    })
  }
})

export type ResultsOutcomeSection = z.infer<typeof resultsOutcomeSectionSchema>

const DOWNSTREAM_AFTER_RESULTS = ['selection', 'coverage', 'goals', 'fit-rem'] as const

export interface ResultsOutcomeExtractedStatus {
  complete: boolean
  referralHoldActive?: boolean
  referralHoldCleared?: boolean
  notNeededDownstream?: {
    steps: readonly ('selection' | 'coverage' | 'goals' | 'fit-rem')[]
    reason: 'medical_referral' | 'no_aids_recommended' | 'deferred' | 'declined'
  } | null
}

/**
 * Pure status extractor for QVR-268's `CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS.resultsOutcome`.
 *
 * - Recording a later non-referral outcome alone never clears a carried-forward hold.
 * - `referralRemovedReason: 'entered_in_error'` removes this visit's erroneous hold without
 *   clearing an unrelated earlier-visit hold.
 * - `medicalClearanceReceived: true` or `referralRemovedReason: 'clearance_received'` emits
 *   `referralHoldCleared: true`, clearing any active earlier-visit hold as well.
 */
export function extractResultsOutcomeStatus(payload: unknown): ResultsOutcomeExtractedStatus {
  const parsed = resultsOutcomeSectionSchema.safeParse(payload)
  if (!parsed.success) {
    return { complete: false }
  }
  const data = parsed.data
  const referralHoldCleared =
    data.outcome !== 'medicalReferral' &&
    (data.medicalClearanceReceived === true || data.referralRemovedReason === 'clearance_received')

  switch (data.outcome) {
    case 'proceedsToRecommendation':
      return {
        complete: true,
        referralHoldActive: false,
        referralHoldCleared,
        notNeededDownstream: null,
      }
    case 'medicalReferral':
      return {
        complete: true,
        referralHoldActive: true,
        referralHoldCleared: false,
        notNeededDownstream: {
          steps: DOWNSTREAM_AFTER_RESULTS,
          reason: 'medical_referral',
        },
      }
    case 'noAidsRecommended':
      return {
        complete: true,
        referralHoldActive: false,
        referralHoldCleared,
        notNeededDownstream: {
          steps: DOWNSTREAM_AFTER_RESULTS,
          reason: 'no_aids_recommended',
        },
      }
    case 'deferred':
      return {
        complete: true,
        referralHoldActive: false,
        referralHoldCleared,
        notNeededDownstream: {
          steps: DOWNSTREAM_AFTER_RESULTS,
          reason: 'deferred',
        },
      }
    case 'declined':
      return {
        complete: true,
        referralHoldActive: false,
        referralHoldCleared,
        notNeededDownstream: {
          steps: DOWNSTREAM_AFTER_RESULTS,
          reason: 'declined',
        },
      }
    default: {
      const _exhaustive: never = data
      return _exhaustive
    }
  }
}
