import { z } from 'zod'

export const dssi11PublishedItemSchema = z
  .object({
    itemKey: z.string().min(1),
    prompt: z.string().min(1),
  })
  .strict()

export type Dssi11PublishedItem = z.infer<typeof dssi11PublishedItemSchema>

export const dssi11PublishedOptionBandSchema = z
  .object({
    label: z.string().min(1),
    points: z.number().finite(),
  })
  .strict()

export type Dssi11PublishedOptionBand = z.infer<typeof dssi11PublishedOptionBandSchema>

export const dssi11ScoreBandSchema = z
  .object({
    min: z.number().finite(),
    max: z.number().finite(),
    label: z.string().min(1),
  })
  .strict()

export type Dssi11ScoreBand = z.infer<typeof dssi11ScoreBandSchema>

export type Dssi11PublishedReference = {
  readonly edition: string
  readonly moduleVersion: string
  readonly items: readonly Dssi11PublishedItem[]
  readonly optionBands: readonly Dssi11PublishedOptionBand[]
  readonly scoreBands: readonly Dssi11ScoreBand[]
}

/**
 * Arrow's published DSSI-11 instrument text, option bands, and score bands.
 * Held `null` under content gate FLO45P-6 until Mark supplies MQ1.
 * Never invent or stand in published clinical reference data.
 */
export const DSSI11_PUBLISHED_REFERENCE: Dssi11PublishedReference | null = null

export type Dssi11ObservedItem = {
  readonly itemKey: string
  readonly observedPrompt: string
}

export type Dssi11ObservedOptionBand = {
  readonly label: string
  readonly points: number
}

export type Dssi11WordingCheckResult =
  | { readonly ok: true; readonly mismatches: readonly [] }
  | {
      readonly ok: false
      readonly reason: 'wording_mismatch' | 'option_band_mismatch'
      readonly mismatches: readonly string[]
    }

function normalizePromptText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Compare observed form item prompts and option bands strictly against Arrow's
 * published DSSI-11 reference (FLO45-8). Never checks missing answers (FLO221P-5).
 */
export function checkDssi11WordingAndBands(
  observedItems: readonly Dssi11ObservedItem[],
  observedOptionBands: readonly Dssi11ObservedOptionBand[],
  reference: Dssi11PublishedReference,
): Dssi11WordingCheckResult {
  const wordingMismatches: string[] = []
  const observedByKey = new Map(observedItems.map((item) => [item.itemKey, item.observedPrompt]))

  for (const expected of reference.items) {
    const observed = observedByKey.get(expected.itemKey)
    if (
      observed == null ||
      normalizePromptText(observed) !== normalizePromptText(expected.prompt)
    ) {
      wordingMismatches.push(expected.itemKey)
    }
  }
  if (observedItems.length !== reference.items.length) {
    for (const observed of observedItems) {
      if (!reference.items.some((item) => item.itemKey === observed.itemKey)) {
        wordingMismatches.push(observed.itemKey)
      }
    }
  }
  if (wordingMismatches.length > 0) {
    return { ok: false, reason: 'wording_mismatch', mismatches: wordingMismatches }
  }

  const bandMismatches: string[] = []
  if (observedOptionBands.length !== reference.optionBands.length) {
    bandMismatches.push('option_band_count')
  }
  const len = Math.max(observedOptionBands.length, reference.optionBands.length)
  for (let i = 0; i < len; i++) {
    const expected = reference.optionBands[i]
    const observed = observedOptionBands[i]
    if (
      expected == null ||
      observed == null ||
      normalizePromptText(observed.label) !== normalizePromptText(expected.label) ||
      observed.points !== expected.points
    ) {
      bandMismatches.push(`option_band_${i}`)
    }
  }
  if (bandMismatches.length > 0) {
    return { ok: false, reason: 'option_band_mismatch', mismatches: bandMismatches }
  }

  return { ok: true, mismatches: [] }
}
