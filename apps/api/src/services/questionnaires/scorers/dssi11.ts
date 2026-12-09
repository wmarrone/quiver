import {
  DSSI11_PUBLISHED_REFERENCE,
  checkDssi11WordingAndBands,
  type Dssi11Outcome,
  type Dssi11PublishedReference,
  type IntakeDssi11Mapping,
} from '@quiver/types'

export type EvaluateDssi11Input = {
  /** Raw answers keyed by Suno source question ID. */
  readonly rawAnswersByQuestionId: ReadonlyMap<string, unknown>
  readonly mapping: IntakeDssi11Mapping | null
  /** Defaults to `DSSI11_PUBLISHED_REFERENCE` (`null` while awaiting MQ1 under FLO45P-6). */
  readonly reference?: Dssi11PublishedReference | null
}

function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

function resolveBandPoints(rawValue: unknown, reference: Dssi11PublishedReference): number | null {
  if (rawValue == null) return null
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    const match = reference.optionBands.find((band) => band.points === rawValue)
    return match ? match.points : null
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim()
    if (trimmed.length === 0) return null
    const byLabel = reference.optionBands.find(
      (band) => normalizeLabel(band.label) === normalizeLabel(trimmed),
    )
    if (byLabel != null) return byLabel.points
    const numeric = Number(trimmed)
    if (Number.isFinite(numeric)) {
      const byPoints = reference.optionBands.find((band) => band.points === numeric)
      if (byPoints != null) return byPoints.points
    }
  }
  return null
}

/**
 * Direct DSSI-11 evaluator called by the intake projector (Bob item 5, FLO221P-5, FLO221C-3).
 *
 * - Returns `unavailable` (`unverified_mapping`) while `DSSI11_PUBLISHED_REFERENCE`
 *   is `null` (MQ1 content gate FLO45P-6).
 * - Returns `unavailable` (`not_present`) when the form mapping includes no DSSI-11 items.
 * - Returns `withheld` strictly for wording or option-band mismatches against the
 *   published reference (FLO45-8).
 * - Never returns `withheld` for missing items (FLO221P-5 / FLO221C-3): provisionally emits
 *   `unavailable` (`missing_items`) until MQ1 confirms partial-response handling.
 */
export function evaluateDssi11Outcome(input: EvaluateDssi11Input): Dssi11Outcome {
  const reference = input.reference === undefined ? DSSI11_PUBLISHED_REFERENCE : input.reference
  if (reference == null) {
    return { status: 'unavailable', reason: 'unverified_mapping' }
  }
  if (input.mapping == null || input.mapping.items.length === 0) {
    return { status: 'unavailable', reason: 'not_present' }
  }

  const provenance = {
    kind: 'module' as const,
    moduleName: 'dssi11',
    moduleVersion: reference.moduleVersion,
  }

  const check = checkDssi11WordingAndBands(
    input.mapping.items.map((item) => ({
      itemKey: item.itemKey,
      observedPrompt: item.observedPrompt,
    })),
    input.mapping.observedOptionBands,
    reference,
  )

  if (!check.ok) {
    return {
      status: 'withheld',
      reason: check.reason,
      mismatches: [...check.mismatches],
      flaggedForClinicalReview: true,
      provenance,
    }
  }

  const mappingByKey = new Map(input.mapping.items.map((item) => [item.itemKey, item]))
  let total = 0
  for (const refItem of reference.items) {
    const mapped = mappingByKey.get(refItem.itemKey)
    if (mapped == null) {
      // Provisional until MQ1 confirms partial-response handling (FLO221C-3).
      return { status: 'unavailable', reason: 'missing_items' }
    }
    const rawValue = input.rawAnswersByQuestionId.get(mapped.sourceQuestionId)
    const points = resolveBandPoints(rawValue, reference)
    if (points == null) {
      // FLO221P-5 / FLO221C-3: never emit `withheld` for missing/blank items;
      // provisionally emit `missing_items` until MQ1 confirms partial-response handling.
      return { status: 'unavailable', reason: 'missing_items' }
    }
    total += points
  }

  const band =
    reference.scoreBands.find((entry) => total >= entry.min && total <= entry.max)?.label ?? null

  return {
    status: 'scored',
    score: total,
    band,
    provenance,
  }
}
