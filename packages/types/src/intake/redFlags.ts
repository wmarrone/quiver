import { INTAKE_CONCEPT_BY_KEY, RED_FLAG_CONCEPTS } from './concepts.js'
import type { IntakeVerificationState } from './snapshotDto.js'

export type IntakeRedFlagItemStatus =
  | 'flagged'
  | 'clear'
  | 'unsure'
  | 'unanswered'
  | 'not_available'
  | 'unknown'

export interface IntakeRedFlagStoredCodeRule {
  readonly flaggedStrings: readonly string[]
  readonly flaggedBooleans: readonly boolean[]
  readonly clearStrings: readonly string[]
  readonly clearBooleans: readonly boolean[]
  readonly unsureStrings: readonly string[]
}

const YES_NO_RED_FLAG_RULE: IntakeRedFlagStoredCodeRule = Object.freeze({
  flaggedStrings: Object.freeze(['yes']),
  flaggedBooleans: Object.freeze([true]),
  clearStrings: Object.freeze(['no']),
  clearBooleans: Object.freeze([false]),
  unsureStrings: Object.freeze([]),
})

const ONSET_RED_FLAG_RULE: IntakeRedFlagStoredCodeRule = Object.freeze({
  flaggedStrings: Object.freeze(['sudden']),
  flaggedBooleans: Object.freeze([]),
  clearStrings: Object.freeze(['gradual']),
  clearBooleans: Object.freeze([]),
  unsureStrings: Object.freeze(['unsure']),
})

/**
 * Pinned stored-code rules for the six `RED_FLAG_CONCEPTS` (QVR-222 AC 4, Bob 8).
 *
 * Accepts both `'yes'` and boolean `true` (and `'no'` / `false`) for the five Yes/No
 * concepts while content gate `FLO45P-6` holds `DEFAULT_INTAKE_RENDER_TEMPLATES` empty.
 * Once `FLO45P-6` lifts and template schemas populate, narrow each concept to its exact
 * stamped storage type.
 */
export const RED_FLAG_STORED_CODE_RULES: Readonly<Record<string, IntakeRedFlagStoredCodeRule>> =
  Object.freeze({
    hearing_asymmetry: YES_NO_RED_FLAG_RULE,
    hearing_onset_pattern: ONSET_RED_FLAG_RULE,
    ear_infections: YES_NO_RED_FLAG_RULE,
    ear_surgery: YES_NO_RED_FLAG_RULE,
    ear_trauma_shape: YES_NO_RED_FLAG_RULE,
    dizziness_imbalance_falls: YES_NO_RED_FLAG_RULE,
  })

export interface IntakeRedFlagItem {
  readonly conceptKey: string
  readonly label: string
  readonly status: IntakeRedFlagItemStatus
}

export interface IntakeRedFlagEvaluation {
  readonly items: readonly IntakeRedFlagItem[]
  readonly flaggedItems: readonly IntakeRedFlagItem[]
  readonly unansweredItems: readonly IntakeRedFlagItem[]
  readonly unsureItems: readonly IntakeRedFlagItem[]
  readonly unavailableItems: readonly IntakeRedFlagItem[]
  readonly allVerifiedAndClear: boolean
}

function classifySingleRedFlag(
  rawValue: unknown,
  verified: boolean,
  rule: IntakeRedFlagStoredCodeRule | undefined,
): IntakeRedFlagItemStatus {
  if (!verified || rule == null) return 'not_available'
  if (rawValue === undefined || rawValue === null) return 'unanswered'
  if (typeof rawValue === 'string') {
    const normalized = rawValue.trim().toLowerCase()
    if (normalized.length === 0) return 'unanswered'
    if (rule.flaggedStrings.includes(normalized)) return 'flagged'
    if (rule.unsureStrings.includes(normalized)) return 'unsure'
    if (rule.clearStrings.includes(normalized)) return 'clear'
    return 'unknown'
  }
  if (typeof rawValue === 'boolean') {
    if (rule.flaggedBooleans.includes(rawValue)) return 'flagged'
    if (rule.clearBooleans.includes(rawValue)) return 'clear'
    return 'unknown'
  }
  return 'unknown'
}

/**
 * Pure display-only evaluator for the six `RED_FLAG_CONCEPTS` (QVR-222 AC 4 & AC 21).
 *
 * - Fails closed on missing or `'unverified'` entries in `conceptVerification` (`not_available`).
 * - Never counts unanswered, unsure, unverified, or unknown values as clear.
 * - `allVerifiedAndClear` is `true` ONLY when all six items are verified, answered, and clear.
 * - Exposes plain concept labels only — never free-text detail answers — and never creates a hold.
 */
export function evaluateIntakeRedFlags(
  answers: Readonly<Record<string, unknown>>,
  conceptVerification: Readonly<Record<string, IntakeVerificationState | undefined>>,
): IntakeRedFlagEvaluation {
  const items: IntakeRedFlagItem[] = RED_FLAG_CONCEPTS.map((conceptKey) => {
    const label = INTAKE_CONCEPT_BY_KEY.get(conceptKey)?.label ?? conceptKey
    const verified = conceptVerification[conceptKey] === 'verified'
    const status = classifySingleRedFlag(
      answers[conceptKey],
      verified,
      RED_FLAG_STORED_CODE_RULES[conceptKey],
    )
    return { conceptKey, label, status }
  })

  const flaggedItems = items.filter((i) => i.status === 'flagged')
  const unansweredItems = items.filter((i) => i.status === 'unanswered')
  const unsureItems = items.filter((i) => i.status === 'unsure')
  const unavailableItems = items.filter(
    (i) => i.status === 'not_available' || i.status === 'unknown',
  )
  const allVerifiedAndClear = items.length > 0 && items.every((i) => i.status === 'clear')

  return {
    items,
    flaggedItems,
    unansweredItems,
    unsureItems,
    unavailableItems,
    allVerifiedAndClear,
  }
}
