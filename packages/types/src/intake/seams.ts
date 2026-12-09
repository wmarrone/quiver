import type { AnswerPath } from '../schemas/questionnaires/answerPath.js'

/**
 * Decision 9 seam (FLO45-9, Flo Q3): clinical SME owns the wellness concern
 * roll-up rule. `null` until clinical SME sign-off — zero hardcoded thresholds
 * anywhere in QVR-45.
 */
export type WellnessRollupPolicy = {
  readonly policyVersion: string
  readonly approvedByClinicalSme: true
  readonly conceptKeys: readonly AnswerPath[]
}

export const DEFAULT_WELLNESS_ROLLUP_POLICY: WellnessRollupPolicy | null = null

/**
 * Decision 11 seam (FLO45-9, Flo Q3): clinical SME owns red-flag evaluation
 * rules for QVR-222. QVR-45 tags red-flag concepts in the catalog and enforces
 * Yes/No requiredness, without rendering red-flag highlights or rules.
 */
export type IntakeRedFlagRuleSet = {
  readonly ruleSetVersion: string
  readonly redFlagConceptKeys: readonly AnswerPath[]
}

/**
 * Deferred Decisions 1 & 3 seam: Suno is the sole v1 intake capture path while
 * `workflow_definition.is_assignable = false`. Care-native send/reuse policies
 * remain inactive.
 */
export type IntakeCapturePolicy = {
  readonly mode: 'suno_import_only'
  readonly careNativeCaptureEnabled: false
}

export const V1_INTAKE_CAPTURE_POLICY: IntakeCapturePolicy = Object.freeze({
  mode: 'suno_import_only',
  careNativeCaptureEnabled: false,
})
