import {
  audgConversionWithheldSchema,
  audgToneConversionSchema,
  canonicalizeTonePointStatus,
  hearingLevelDb,
} from '@quiver/types'
import { audgCarryForwardEarKey } from '../../cdr/audiogram/splConversion/carryForwardStoredHearingLevel'

export type AudgBackfillCounts = {
  missingStimulusBefore: number
  missingStimulusAfter: number
  audg_stimulus_undetermined: number
  /** Tone points whose status is absent, not a string, or not a known status word. */
  audg_tone_status_unrecognized: number
  /** Projected ear tone points whose level unit is SPL. Integers only. */
  audg_level_unit_spl: number
  /** Projected ear tone points whose level unit is unrecognised. Integers only. */
  audg_level_unit_unknown: number
  /** Projected ear tone points with a stored conversion. Integers only. */
  audg_spl_converted: number
  /** Projected ear SPL tone points left as SPL with conversionWithheld. Integers only. */
  audg_spl_left_as_spl: number
  /** Paired ear tone points whose stored conversion.tableVersion differs from the projected one. */
  audg_table_version_changed: number
  /** Matching stored conversions carried forward while the reference table is unavailable. */
  audg_conversion_held: number
  /** Stored conversions dropped to unconverted SPL while the reference table is unavailable. */
  audg_conversion_downgraded: number
  projectionCount: number
  /** New AUDG rows whose only parsed content is Weber. Included in projectionCount. */
  audg_weber_only_created: number
  /** New AUDG rows whose only parsed content is additional masking. Included in projectionCount. */
  audg_masking_only_created: number
  /** New AUDG rows whose only parsed content is Weber and additional masking. Included in projectionCount. */
  audg_weber_and_masking_only_created: number
}

/** Static summary note. No clinical values. */
export const AUDG_COLLECTION_ONLY_CREATED_NOTE =
  'New rows whose only content is Weber, additional masking, or both are included in the projection count and add nothing to Bullseye or ASI.'

export function emptyAudgBackfillCounts(): AudgBackfillCounts {
  return {
    missingStimulusBefore: 0,
    missingStimulusAfter: 0,
    audg_stimulus_undetermined: 0,
    audg_tone_status_unrecognized: 0,
    audg_level_unit_spl: 0,
    audg_level_unit_unknown: 0,
    audg_spl_converted: 0,
    audg_spl_left_as_spl: 0,
    audg_table_version_changed: 0,
    audg_conversion_held: 0,
    audg_conversion_downgraded: 0,
    projectionCount: 0,
    audg_weber_only_created: 0,
    audg_masking_only_created: 0,
    audg_weber_and_masking_only_created: 0,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value != null && !Array.isArray(value)
}

/** Key-stable JSON so a re-run can compare stored AUDG bytes to the projection. */
export function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value))
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue)
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) continue
    out[key] = sortValue(value[key])
  }
  return out
}

export function audgDataBytesEqual(stored: unknown, projected: unknown): boolean {
  return stableJson(stored) === stableJson(projected)
}

function omittedStimulus(value: unknown): boolean {
  if (value == null) return true
  if (typeof value !== 'string') return true
  return value.trim().length === 0
}

function earsOf(data: unknown): Record<string, unknown>[] {
  if (!isRecord(data) || !Array.isArray(data.ears)) return []
  return data.ears.filter(isRecord)
}

function isStoredOmission(ear: Record<string, unknown> | undefined): boolean {
  if (ear == null) return false
  if (ear.earSide !== 'left' && ear.earSide !== 'right') return false
  return omittedStimulus(ear.stimulusOutput)
}

type EarBucket = 'left' | 'right' | 'other'

function earBucket(ear: Record<string, unknown>): EarBucket {
  if (ear.earSide === 'left' || ear.earSide === 'right') return ear.earSide
  return 'other'
}

/**
 * Pair within one ear. A stored ear with a stimulus matches that stimulus
 * first, so AC and BC on the same side survive a reorder. Anything else takes
 * the next unused projected ear on that side.
 */
function pairsForBucket(
  storedEars: Record<string, unknown>[],
  projectedEars: Record<string, unknown>[],
): Array<[Record<string, unknown> | undefined, Record<string, unknown> | undefined]> {
  const projected = projectedEars.map((ear) => ({ ear, used: false }))
  const pairs: Array<[Record<string, unknown> | undefined, Record<string, unknown> | undefined]> =
    []
  for (const storedEar of storedEars) {
    const stimulus = storedEar.stimulusOutput
    let match =
      typeof stimulus === 'string' && stimulus.trim().length > 0
        ? projected.find((row) => !row.used && row.ear.stimulusOutput === stimulus)
        : undefined
    if (match == null) {
      match = projected.find((row) => !row.used)
    }
    if (match != null) {
      match.used = true
      pairs.push([storedEar, match.ear])
    } else {
      pairs.push([storedEar, undefined])
    }
  }
  for (const row of projected) {
    if (!row.used) pairs.push([undefined, row.ear])
  }
  return pairs
}

export function accountAudgPair(
  stored: unknown,
  projected: unknown,
  carryForwardCounts?: { held: number; downgraded: number },
): AudgBackfillCounts {
  const storedBy: Record<EarBucket, Record<string, unknown>[]> = {
    left: [],
    right: [],
    other: [],
  }
  const projectedBy: Record<EarBucket, Record<string, unknown>[]> = {
    left: [],
    right: [],
    other: [],
  }
  for (const ear of earsOf(stored)) storedBy[earBucket(ear)].push(ear)
  for (const ear of earsOf(projected)) projectedBy[earBucket(ear)].push(ear)
  const counts = emptyAudgBackfillCounts()
  for (const side of ['left', 'right', 'other'] as const) {
    for (const [storedEar, projectedEar] of pairsForBucket(storedBy[side], projectedBy[side])) {
      const omission = isStoredOmission(storedEar)
      if (omission) counts.missingStimulusBefore++
      if (projectedEar != null && omittedStimulus(projectedEar.stimulusOutput)) {
        counts.audg_stimulus_undetermined++
      }
      if (omission && (projectedEar == null || omittedStimulus(projectedEar.stimulusOutput))) {
        counts.missingStimulusAfter++
      }
    }
  }
  accountProjectedLevelUnits(projected, counts)
  counts.audg_table_version_changed = countChangedTableVersions(stored, projected)
  counts.audg_conversion_held = carryForwardCounts?.held ?? 0
  counts.audg_conversion_downgraded = carryForwardCounts?.downgraded ?? 0
  if (projected != null && !audgDataBytesEqual(stored, projected)) {
    counts.projectionCount = 1
  }
  counts.audg_tone_status_unrecognized = unrecognizedTonePointCount(projected)
  if (stored == null) {
    const created = collectionOnlyCreate(projected)
    if (created === 'weber') counts.audg_weber_only_created = 1
    else if (created === 'masking') counts.audg_masking_only_created = 1
    else if (created === 'both') counts.audg_weber_and_masking_only_created = 1
  }
  return counts
}

const TONE_POINT_SECTIONS = ['ears', 'uncomfortableLevel'] as const

/**
 * Points that leave scoring under the status-less ruling.
 * Speech points stay a free string and are not counted.
 * The token is not logged.
 */
function unrecognizedTonePointCount(data: unknown): number {
  if (!isRecord(data)) return 0
  let count = 0
  for (const section of TONE_POINT_SECTIONS) {
    const ears = data[section]
    if (!Array.isArray(ears)) continue
    for (const ear of ears) {
      if (!isRecord(ear) || !Array.isArray(ear.tonePoints)) continue
      for (const point of ear.tonePoints) {
        if (!isRecord(point)) continue
        if (canonicalizeTonePointStatus(point.status) === 'Unrecognized') count++
      }
    }
  }
  return count
}

/** Ear tone points only. Uncomfortable-level sections are not on the scoring maps. */
function accountProjectedLevelUnits(projected: unknown, counts: AudgBackfillCounts): void {
  for (const ear of earsOf(projected)) {
    if (!Array.isArray(ear.tonePoints)) continue
    for (const point of ear.tonePoints) {
      if (!isRecord(point)) continue
      if (point.levelUnit === 'spl') {
        counts.audg_level_unit_spl++
        const convertedHl = hearingLevelDb({
          levelDb: typeof point.levelDb === 'number' ? point.levelDb : null,
          levelUnit: 'spl',
          hearingLevelDbConverted:
            typeof point.hearingLevelDbConverted === 'number'
              ? point.hearingLevelDbConverted
              : null,
          conversion: point.conversion,
          conversionWithheld: point.conversionWithheld,
        })
        if (convertedHl != null) {
          counts.audg_spl_converted++
        } else if (audgConversionWithheldSchema.safeParse(point.conversionWithheld).success) {
          counts.audg_spl_left_as_spl++
        }
      } else if (point.levelUnit === 'unknown') {
        counts.audg_level_unit_unknown++
      }
    }
  }
}

function pointTableVersion(point: Record<string, unknown>): string | null {
  if (point.levelUnit !== 'spl') return null
  const convertedHl = hearingLevelDb({
    levelDb: typeof point.levelDb === 'number' ? point.levelDb : null,
    levelUnit: 'spl',
    hearingLevelDbConverted:
      typeof point.hearingLevelDbConverted === 'number' ? point.hearingLevelDbConverted : null,
    conversion: point.conversion,
    conversionWithheld: point.conversionWithheld,
  })
  if (convertedHl == null) return null
  const parsed = audgToneConversionSchema.safeParse(point.conversion)
  if (!parsed.success) return null
  return 'tableVersion' in parsed.data ? parsed.data.tableVersion : null
}

function countChangedTableVersions(stored: unknown, projected: unknown): number {
  const storedPool = earsOf(stored).map((ear) => ({
    ear,
    key: audgCarryForwardEarKey(ear),
    used: false,
  }))
  let changed = 0
  for (const projectedEar of earsOf(projected)) {
    if (!Array.isArray(projectedEar.tonePoints)) continue
    const key = audgCarryForwardEarKey(projectedEar)
    const match = storedPool.find((entry) => !entry.used && entry.key === key)
    if (match == null || !Array.isArray(match.ear.tonePoints)) continue
    match.used = true

    const storedByFreq = new Map<number, Record<string, unknown>[]>()
    for (const sp of match.ear.tonePoints) {
      if (!isRecord(sp) || typeof sp.frequencyHz !== 'number') continue
      const list = storedByFreq.get(sp.frequencyHz) ?? []
      list.push(sp)
      storedByFreq.set(sp.frequencyHz, list)
    }

    const projectedByFreq = new Map<number, Record<string, unknown>[]>()
    for (const pp of projectedEar.tonePoints) {
      if (!isRecord(pp) || typeof pp.frequencyHz !== 'number') continue
      const list = projectedByFreq.get(pp.frequencyHz) ?? []
      list.push(pp)
      projectedByFreq.set(pp.frequencyHz, list)
    }

    for (const [freq, projectedAtFreq] of projectedByFreq.entries()) {
      const storedAtFreq = storedByFreq.get(freq) ?? []
      if (storedAtFreq.length !== 1 || projectedAtFreq.length !== 1) continue
      const storedVersion = pointTableVersion(storedAtFreq[0]!)
      const projectedVersion = pointTableVersion(projectedAtFreq[0]!)
      if (storedVersion != null && projectedVersion != null && storedVersion !== projectedVersion) {
        changed++
      }
    }
  }
  return changed
}

const OTHER_AUDG_CONTENT_KEYS = [
  'speechDiscrimination',
  'speechReception',
  'uncomfortableLevel',
  'ptaAverages',
] as const

function hasCollection(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  return isRecord(value) && Object.keys(value).length > 0
}

/**
 * A document that previously returned null and now projects. Ears, speech,
 * uncomfortable level, and PTA averages are other content, so a tone audiogram
 * that also carries Weber is not one of these rows.
 */
function collectionOnlyCreate(projected: unknown): 'weber' | 'masking' | 'both' | null {
  if (!isRecord(projected)) return null
  if (earsOf(projected).length > 0) return null
  for (const key of OTHER_AUDG_CONTENT_KEYS) {
    if (hasCollection(projected[key])) return null
  }
  const hasWeber = hasCollection(projected.weber)
  const hasMasking = hasCollection(projected.additionalMasking)
  if (hasWeber && hasMasking) return 'both'
  if (hasWeber) return 'weber'
  if (hasMasking) return 'masking'
  return null
}

export function addAudgBackfillCounts(target: AudgBackfillCounts, extra: AudgBackfillCounts): void {
  target.missingStimulusBefore += extra.missingStimulusBefore
  target.missingStimulusAfter += extra.missingStimulusAfter
  target.audg_stimulus_undetermined += extra.audg_stimulus_undetermined
  target.audg_tone_status_unrecognized += extra.audg_tone_status_unrecognized
  target.audg_level_unit_spl += extra.audg_level_unit_spl
  target.audg_level_unit_unknown += extra.audg_level_unit_unknown
  target.audg_spl_converted += extra.audg_spl_converted
  target.audg_spl_left_as_spl += extra.audg_spl_left_as_spl
  target.audg_table_version_changed += extra.audg_table_version_changed
  target.audg_conversion_held += extra.audg_conversion_held
  target.audg_conversion_downgraded += extra.audg_conversion_downgraded
  target.projectionCount += extra.projectionCount
  target.audg_weber_only_created += extra.audg_weber_only_created
  target.audg_masking_only_created += extra.audg_masking_only_created
  target.audg_weber_and_masking_only_created += extra.audg_weber_and_masking_only_created
}
