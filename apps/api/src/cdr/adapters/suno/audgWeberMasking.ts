import type {
  AudgAdditionalMaskingPointV1,
  AudgDataV1,
  AudgTransducer,
  AudgWeberLateralization,
  AudgWeberV1,
} from '@quiver/types'
import { isRecord } from './guards'
import { classifyStimulusSignalOutput, type UnrecognizedTokenLog } from './stimulusSignalOutput'

/**
 * Weber and AdditionalMasking for the shared AudgDataV1. Pure: no logging.
 * An unrecognized lateralization becomes `unknown` and is not reported.
 * An unrecognized element shape omits that collection and reports field and shape.
 * AdditionalMasking stimulus tokens still go through the shared classifier.
 */

export type WeberMaskingProjection = {
  weber?: AudgWeberV1
  additionalMasking?: AudgAdditionalMaskingPointV1[]
}

const LATERALIZATION: Record<string, Exclude<AudgWeberLateralization, 'unknown'>> = {
  left: 'left',
  right: 'right',
  center: 'midline',
  midline: 'midline',
  middle: 'midline',
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

function parseNum(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = parseFloat(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function stimulusRaw(conditions: Record<string, unknown> | null): unknown {
  if (conditions == null) return undefined
  return conditions.StimulusSignalOutput ?? conditions.stimulusSignalOutput
}

function conditionsOf(section: Record<string, unknown>): Record<string, unknown> | null {
  return isRecord(section.AudMeasurementConditions) ? section.AudMeasurementConditions : null
}

/** Whole-token match. A string that merely contains left or right stays unknown. */
export function lateralizationFromToken(raw: unknown): AudgWeberLateralization {
  if (typeof raw !== 'string') return 'unknown'
  const token = raw.trim().toLowerCase()
  return LATERALIZATION[token] ?? 'unknown'
}

/**
 * Format 502 `WeberPoint` `PointStatus` only.
 * This is the one map to change if the licensed records keep the side elsewhere.
 * It does not use the format 500 table, so `middle` and `midline` stay unknown.
 */
const POINT_STATUS_LATERALIZATION: Record<string, Exclude<AudgWeberLateralization, 'unknown'>> = {
  left: 'left',
  right: 'right',
  center: 'midline',
}

export function lateralizationFromPointStatus(raw: unknown): AudgWeberLateralization {
  if (typeof raw !== 'string') return 'unknown'
  const token = raw.trim().toLowerCase()
  return POINT_STATUS_LATERALIZATION[token] ?? 'unknown'
}

function firstLateralization(record: Record<string, unknown>): unknown {
  if (record.WeberValue != null) return record.WeberValue
  if (record.WeberLocation != null) return record.WeberLocation
  if (record.Lateralization != null) return record.Lateralization
  return undefined
}

function mapWeberPointObjects(
  pointsRaw: unknown[],
): Array<{ frequencyHz: number; lateralization: AudgWeberLateralization }> {
  const points: Array<{ frequencyHz: number; lateralization: AudgWeberLateralization }> = []
  for (const point of pointsRaw) {
    if (!isRecord(point)) continue
    const frequencyHz = parseNum(point.StimulusFrequency)
    if (frequencyHz == null) continue
    points.push({
      frequencyHz,
      lateralization: lateralizationFromToken(firstLateralization(point)),
    })
  }
  return points
}

function zipWeberParallel(
  section: Record<string, unknown>,
): Array<{ frequencyHz: number; lateralization: AudgWeberLateralization }> {
  if (!('StimulusFrequency' in section)) return []
  const frequencies = asArray(section.StimulusFrequency)
  const lateralRaw = firstLateralization(section)
  const lateralizations = lateralRaw == null ? [] : asArray(lateralRaw)
  if (frequencies.length !== lateralizations.length) return []
  const points: Array<{ frequencyHz: number; lateralization: AudgWeberLateralization }> = []
  for (let index = 0; index < frequencies.length; index += 1) {
    const frequencyHz = parseNum(frequencies[index])
    if (frequencyHz == null) continue
    points.push({
      frequencyHz,
      lateralization: lateralizationFromToken(lateralizations[index]),
    })
  }
  return points
}

function weberPointList(section: Record<string, unknown>): unknown[] | null {
  if ('TonePoints' in section) return asArray(section.TonePoints)
  if ('WeberPoint' in section) return asArray(section.WeberPoint)
  if ('WeberPoints' in section) return asArray(section.WeberPoints)
  return null
}

function mapWeber(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgWeberV1 | undefined {
  const raw = std.Weber ?? std.weber
  if (raw == null) return undefined
  const points: AudgWeberV1['points'] = []
  let transducer: AudgTransducer | undefined
  for (const section of asArray(raw)) {
    if (!isRecord(section)) continue
    const classified = classifyStimulusSignalOutput(
      stimulusRaw(conditionsOf(section)),
      onUnrecognized,
    )
    if (transducer == null && classified.transducer != null) transducer = classified.transducer
    const listed = weberPointList(section)
    const sectionPoints = listed != null ? mapWeberPointObjects(listed) : zipWeberParallel(section)
    points.push(...sectionPoints)
  }
  if (points.length === 0) return undefined
  return {
    earSide: 'binaural',
    ...(transducer != null ? { transducer } : {}),
    points,
  }
}

function maskerFields(
  conditions: Record<string, unknown> | null,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): Pick<AudgAdditionalMaskingPointV1, 'earSide' | 'stimulusOutput' | 'transducer'> {
  const classified = classifyStimulusSignalOutput(stimulusRaw(conditions), onUnrecognized)
  return {
    ...(classified.stimulusOutput != null ? { stimulusOutput: classified.stimulusOutput } : {}),
    ...(classified.earSide != null ? { earSide: classified.earSide } : {}),
    ...(classified.transducer != null ? { transducer: classified.transducer } : {}),
  }
}

function maskingPointRecords(section: Record<string, unknown>): Record<string, unknown>[] {
  if ('TonePoints' in section) return asArray(section.TonePoints).filter(isRecord)
  if ('TonePoint' in section) return asArray(section.TonePoint).filter(isRecord)
  return [section]
}

function mapMaskingPoint(
  point: Record<string, unknown>,
  fields: Pick<AudgAdditionalMaskingPointV1, 'earSide' | 'stimulusOutput' | 'transducer'>,
): AudgAdditionalMaskingPointV1 | null {
  const frequencyHz = parseNum(point.StimulusFrequency ?? point.MaskingFrequency)
  const maskingLevelDb = parseNum(point.MaskingLevel ?? point.MaskingDBLevel)
  if (frequencyHz == null || maskingLevelDb == null) return null
  return { frequencyHz, maskingLevelDb, ...fields }
}

function mapAdditionalMasking(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgAdditionalMaskingPointV1[] | undefined {
  const raw = std.AdditionalMasking ?? std.additionalMasking
  if (raw == null) return undefined
  const points: AudgAdditionalMaskingPointV1[] = []
  for (const section of asArray(raw)) {
    if (!isRecord(section)) continue
    const fields = maskerFields(conditionsOf(section), onUnrecognized)
    for (const point of maskingPointRecords(section)) {
      const mapped = mapMaskingPoint(point, fields)
      if (mapped != null) points.push(mapped)
    }
  }
  return points.length > 0 ? points : undefined
}

function present(std: Record<string, unknown>, key: string): boolean {
  return std[key] != null
}

function childRecords(
  section: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown>[] {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(section, key) && section[key] != null) {
      return asArray(section[key]).filter(isRecord)
    }
  }
  return []
}

function nestedMaskingPoints(point: Record<string, unknown>): Record<string, unknown>[] {
  if (point.AdditionalMaskingPoint == null) return []
  return asArray(point.AdditionalMaskingPoint).filter(isRecord)
}

const WALKED_MASKING_PARENTS = [
  { section: 'ToneThresholdAudiogram', pointKeys: ['TonePoints', 'TonePoint'] },
  { section: 'SpeechDiscriminationAudiogram', pointKeys: ['SpeechDiscriminationPoints'] },
] as const

const UNWALKED_MASKING_PARENTS = [
  { section: 'SpeechReceptionThresholdAudiogram', pointKeys: ['SpeechReceptionPoints'] },
  { section: 'UncomfortableLevel', pointKeys: ['TonePoints', 'TonePoint'] },
  { section: 'MostComfortableLevel', pointKeys: ['TonePoints', 'TonePoint'] },
  {
    section: 'SpeechMostComfortableLevel',
    pointKeys: ['SpeechMostComfortablePoints', 'SpeechMostComfortablePoint'],
  },
  {
    section: 'SpeechUncomfortableLevel',
    pointKeys: ['SpeechUncomfortablePoints', 'SpeechUncomfortablePoint'],
  },
] as const

type MaskingParentGroup =
  | (typeof WALKED_MASKING_PARENTS)[number]
  | (typeof UNWALKED_MASKING_PARENTS)[number]

type NestedMaskingParent = {
  section: Record<string, unknown>
  point: Record<string, unknown>
  masking: Record<string, unknown>
}

function collectNestedMasking(
  std: Record<string, unknown>,
  groups: readonly MaskingParentGroup[],
): { parents: NestedMaskingParent[]; loose: boolean } {
  const parents: NestedMaskingParent[] = []
  let loose = false
  for (const group of groups) {
    for (const section of asArray(std[group.section]).filter(isRecord)) {
      if (section.AdditionalMaskingPoint != null) loose = true
      for (const point of childRecords(section, group.pointKeys)) {
        for (const masking of nestedMaskingPoints(point)) {
          parents.push({ section, point, masking })
        }
      }
    }
  }
  return { parents, loose }
}

function isNormalMaskingStatus(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'normal'
}

function mapFormat502Weber(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgWeberV1 | undefined {
  const sections = asArray(std.WeberPoints)
  if (sections.some((section) => !isRecord(section) || !('WeberPoint' in section))) {
    onUnrecognized?.({ field: 'Weber', shape: 'unrecognized' })
    return undefined
  }
  const points: AudgWeberV1['points'] = []
  let transducer: AudgTransducer | undefined
  for (const section of sections) {
    if (!isRecord(section)) continue
    const classified = classifyStimulusSignalOutput(
      stimulusRaw(conditionsOf(section)),
      onUnrecognized,
    )
    if (transducer == null && classified.transducer != null) transducer = classified.transducer
    for (const point of asArray(section.WeberPoint)) {
      if (!isRecord(point)) continue
      const frequencyHz = parseNum(point.StimulusFrequency)
      if (frequencyHz == null) continue
      points.push({
        frequencyHz,
        lateralization: lateralizationFromPointStatus(point.PointStatus),
      })
    }
  }
  if (points.length === 0) return undefined
  return {
    earSide: 'binaural',
    ...(transducer != null ? { transducer } : {}),
    points,
  }
}

function projectWeber(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgWeberV1 | undefined {
  const format500 = present(std, 'Weber') || present(std, 'weber')
  const format502 = present(std, 'WeberPoints')
  if (!format500 && !format502) return undefined
  if (format500 && format502) {
    onUnrecognized?.({ field: 'Weber', shape: 'unrecognized' })
    return undefined
  }
  if (format500) return mapWeber(std, onUnrecognized)
  return mapFormat502Weber(std, onUnrecognized)
}

function mapFormat502Masking(
  parents: readonly NestedMaskingParent[],
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgAdditionalMaskingPointV1[] | undefined {
  const points: AudgAdditionalMaskingPointV1[] = []
  let omitted = 0
  for (const { section, point, masking } of parents) {
    if (!isNormalMaskingStatus(masking.AdditionalMaskingPointStatus)) {
      omitted += 1
      continue
    }
    const frequencyHz = parseNum(point.StimulusFrequency)
    const maskingLevelDb = parseNum(masking.AdditionalMaskingLevel)
    if (frequencyHz == null || maskingLevelDb == null) continue
    points.push({
      frequencyHz,
      maskingLevelDb,
      ...maskerFields(conditionsOf(section), onUnrecognized),
    })
  }
  if (omitted > 0) {
    onUnrecognized?.({
      field: 'AdditionalMasking',
      shape: 'non-normal-status',
      omittedCount: omitted,
    })
  }
  return points.length > 0 ? points : undefined
}

function projectAdditionalMasking(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgAdditionalMaskingPointV1[] | undefined {
  const topLevel = present(std, 'AdditionalMasking') || present(std, 'additionalMasking')
  const walked = collectNestedMasking(std, WALKED_MASKING_PARENTS)
  const unwalked = collectNestedMasking(std, UNWALKED_MASKING_PARENTS)
  const stray = present(std, 'AdditionalMaskingPoint')
  if (
    stray ||
    walked.loose ||
    unwalked.loose ||
    unwalked.parents.length > 0 ||
    (topLevel && walked.parents.length > 0)
  ) {
    onUnrecognized?.({ field: 'AdditionalMasking', shape: 'unrecognized' })
    return undefined
  }
  if (topLevel) return mapAdditionalMasking(std, onUnrecognized)
  if (walked.parents.length === 0) return undefined
  return mapFormat502Masking(walked.parents, onUnrecognized)
}

export function mapWeberAndAdditionalMasking(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): WeberMaskingProjection {
  return {
    weber: projectWeber(std, onUnrecognized),
    additionalMasking: projectAdditionalMasking(std, onUnrecognized),
  }
}

/**
 * When the private projection wins, keep HIMSA Weber and AdditionalMasking
 * that the private object omitted. Does not score either collection.
 */
export function retainHimsaWeberAndMasking(
  chosen: AudgDataV1,
  himsa: AudgDataV1 | null,
): AudgDataV1 {
  if (himsa == null) return chosen
  const weber = chosen.weber ?? himsa.weber
  const additionalMasking = chosen.additionalMasking ?? himsa.additionalMasking
  if (weber === chosen.weber && additionalMasking === chosen.additionalMasking) return chosen
  return {
    ...chosen,
    ...(weber != null ? { weber } : {}),
    ...(additionalMasking != null ? { additionalMasking } : {}),
  }
}
