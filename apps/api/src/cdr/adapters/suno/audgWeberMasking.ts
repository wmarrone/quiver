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

export function mapWeberAndAdditionalMasking(
  std: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): WeberMaskingProjection {
  return {
    weber: mapWeber(std, onUnrecognized),
    additionalMasking: mapAdditionalMasking(std, onUnrecognized),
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
