import type { z } from 'zod'
import {
  type audgEarV1Schema,
  type audgSpeechPointV1Schema,
  type audgSpeechSectionV1Schema,
  canonicalizeTonePointStatus,
  isToneThreshold,
  isUnsupportedSpeechSignalOutput,
  type AudgDataV1,
} from '@quiver/types'
import { isRecord } from './guards'
import {
  audgEarSideFromHimsaText,
  classifyStimulusSignalOutput,
  readStimulusDbWeighting,
  stimulusDbWeightingRaw,
  type UnrecognizedTokenLog,
} from './stimulusSignalOutput'
import type { EarSideKey } from './sunoEarSide'

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

function parseNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim().length > 0) {
    const n = parseFloat(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function parseBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  if (v === 'true' || v === '1') return true
  if (v === 'false' || v === '0') return false
  return null
}

export function earFromHimsaSide(side: unknown, fallback: EarSideKey): EarSideKey {
  if (typeof side !== 'string') return fallback
  const lower = side.trim().toLowerCase()
  if (lower === 'binaural') return fallback
  if (lower.includes('left')) return 'left'
  if (lower.includes('right')) return 'right'
  return fallback
}

/** Noah 500: tested ear is often on `AudMeasurementConditions.StimulusSignalOutput` (e.g. InsertPhoneRight). */
export function earSideFromAudMeasurementConditions(
  conditions: Record<string, unknown> | null,
  fallback: EarSideKey,
): EarSideKey {
  if (conditions == null) return fallback
  const fromStimulus = earFromHimsaSide(
    conditions.StimulusSignalOutput ?? conditions.stimulusSignalOutput,
    'unknown',
  )
  if (fromStimulus !== 'unknown') return fromStimulus
  return earFromHimsaSide(conditions.EarSide ?? conditions.earSide, fallback)
}

function stimulusRawFromConditions(conditions: Record<string, unknown> | null): unknown {
  if (conditions == null) return undefined
  return conditions.StimulusSignalOutput ?? conditions.stimulusSignalOutput
}

function hearingConditionFromAudMeasurementConditions(
  conditions: Record<string, unknown> | null,
): string | undefined {
  if (conditions == null) return undefined
  const raw =
    conditions.HearingInstrument_1_Condition ??
    conditions.HearingInstrumentCondition ??
    conditions.HACondition
  return typeof raw === 'string' ? raw : undefined
}

function mapToneAdditionalMaskingPoint(
  raw: unknown,
): z.infer<typeof audgEarV1Schema>['tonePoints'][number]['additionalMaskingPoint'] {
  const candidates = asArray(raw).filter(isRecord)
  for (const amp of candidates) {
    const levelDb = parseNum(amp.AdditionalStimulusLevel ?? amp.StimulusLevel)
    const maskingLevelDb = parseNum(amp.AdditionalMaskingLevel ?? amp.MaskingLevel)
    const status = canonicalizeTonePointStatus(
      amp.AdditionalMaskingPointStatus ?? amp.TonePointStatus,
    )
    if (isToneThreshold(status) && levelDb == null) continue
    if (levelDb == null && maskingLevelDb == null && status === 'Unrecognized') continue
    return {
      ...(levelDb != null ? { levelDb } : {}),
      ...(maskingLevelDb != null ? { maskingLevelDb } : {}),
      status,
    }
  }
  return undefined
}

function mapTonePointsFromHimsa(
  pointsRaw: unknown[],
  levelUnit: z.infer<typeof audgEarV1Schema>['tonePoints'][number]['levelUnit'],
): z.infer<typeof audgEarV1Schema>['tonePoints'] {
  return pointsRaw
    .map((pt) => {
      if (!isRecord(pt)) return null
      const freq = parseNum(pt.StimulusFrequency ?? pt.Frequency)
      if (freq == null) return null
      const level = parseNum(pt.StimulusLevel ?? pt.Level)
      const status = canonicalizeTonePointStatus(pt.TonePointStatus)
      if (isToneThreshold(status) && level == null) return null
      const maskedField = parseBool(pt.Masked)
      const maskingLevelDb = parseNum(pt.MaskingLevel ?? pt.MaskingDBLevel)
      const additionalMaskingPoint = mapToneAdditionalMaskingPoint(pt.AdditionalMaskingPoint)
      return {
        frequencyHz: freq,
        ...(level != null ? { levelDb: level } : {}),
        ...(levelUnit != null ? { levelUnit } : {}),
        status,
        masked: maskedField ?? maskingLevelDb != null,
        maskingLevelDb: maskingLevelDb ?? undefined,
        ...(additionalMaskingPoint != null ? { additionalMaskingPoint } : {}),
      }
    })
    .filter((p): p is NonNullable<typeof p> => p != null)
}

function classifiedToneEar(
  earElement: unknown,
  audConditions: Record<string, unknown> | null,
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): Pick<AudgDataV1['ears'][number], 'earSide' | 'stimulusOutput' | 'transducer'> {
  const classified = classifyStimulusSignalOutput(
    stimulusRawFromConditions(audConditions),
    onUnrecognized,
  )
  const fromElement = audgEarSideFromHimsaText(earElement)
  const fromConditions =
    fromElement == null ? earSideFromAudMeasurementConditions(audConditions, 'unknown') : 'unknown'
  const earSide =
    classified.earSide ??
    fromElement ??
    (fromConditions !== 'unknown' ? fromConditions : fallbackEar)
  return {
    earSide,
    stimulusOutput: classified.stimulusOutput,
    transducer: classified.transducer,
  }
}

export function mapAudiogramEarSections(
  sections: unknown[],
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgDataV1['ears'] {
  const ears: AudgDataV1['ears'] = []
  for (const ag of sections) {
    if (!isRecord(ag)) continue
    const audConditions = isRecord(ag.AudMeasurementConditions) ? ag.AudMeasurementConditions : null
    const tone = classifiedToneEar(
      ag.EarSide ?? ag.earSide,
      audConditions,
      fallbackEar,
      onUnrecognized,
    )
    const pointsRaw = asArray(ag.TonePoints ?? ag.TonePoint)
    const weighting = readStimulusDbWeighting(stimulusDbWeightingRaw(audConditions), onUnrecognized)
    const tonePoints = mapTonePointsFromHimsa(pointsRaw, weighting.levelUnit)
    if (tonePoints.length === 0) continue
    ears.push({
      earSide: tone.earSide,
      stimulusOutput: tone.stimulusOutput,
      transducer: tone.transducer,
      hearingInstrumentCondition:
        typeof ag.HearingInstrumentCondition === 'string'
          ? ag.HearingInstrumentCondition
          : hearingConditionFromAudMeasurementConditions(audConditions),
      conditions: audConditions ?? undefined,
      tonePoints,
    })
  }
  return ears
}

type SpeechPoint = z.infer<typeof audgSpeechPointV1Schema>

function speechPointStatus(pt: Record<string, unknown>): string | undefined {
  if (typeof pt.SpeechPointStatus === 'string') return pt.SpeechPointStatus
  if (typeof pt.TonePointStatus === 'string') return pt.TonePointStatus
  return undefined
}

function mapSpeechAdditionalMaskingPoint(raw: unknown): SpeechPoint['additionalMaskingPoint'] {
  const candidates = asArray(raw).filter(isRecord)
  for (const amp of candidates) {
    const stimulusLevelDb = parseNum(amp.AdditionalStimulusLevel ?? amp.StimulusLevel)
    const maskingLevelDb = parseNum(amp.AdditionalMaskingLevel ?? amp.MaskingLevel)
    const status =
      typeof amp.AdditionalMaskingPointStatus === 'string'
        ? amp.AdditionalMaskingPointStatus.trim() || undefined
        : undefined
    if (stimulusLevelDb == null) continue
    return {
      stimulusLevelDb,
      ...(maskingLevelDb != null ? { maskingLevelDb } : {}),
      ...(status != null ? { status } : {}),
    }
  }
  return undefined
}

function mapSpeechPoint(pt: unknown): SpeechPoint | null {
  if (!isRecord(pt)) return null
  const stimulusLevelDb = parseNum(pt.StimulusLevel ?? pt.Level)
  const scorePercent = parseNum(pt.ScorePercent)
  const status = speechPointStatus(pt)
  const maskingLevelDb = parseNum(pt.MaskingLevel ?? pt.MaskingDBLevel)
  const additionalMaskingPoint = mapSpeechAdditionalMaskingPoint(pt.AdditionalMaskingPoint)
  if (stimulusLevelDb == null && scorePercent == null && status == null) return null
  return {
    stimulusLevelDb: stimulusLevelDb ?? undefined,
    scorePercent: scorePercent ?? undefined,
    status,
    ...(maskingLevelDb != null ? { maskingLevelDb } : {}),
    ...(additionalMaskingPoint != null ? { additionalMaskingPoint } : {}),
  }
}

function speechPointsRaw(
  section: Record<string, unknown>,
  pointsKey: string | readonly string[],
): unknown {
  const keys = typeof pointsKey === 'string' ? [pointsKey] : pointsKey
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(section, key) && section[key] != null) {
      return section[key]
    }
  }
  return undefined
}

function speechSectionFromElement(
  ag: unknown,
  pointsKey: string | readonly string[],
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): z.infer<typeof audgSpeechSectionV1Schema> | null {
  if (!isRecord(ag)) return null
  const audConditions = isRecord(ag.AudMeasurementConditions) ? ag.AudMeasurementConditions : null
  if (isUnsupportedSpeechSignalOutput(stimulusRawFromConditions(audConditions))) return null
  const tone = classifiedToneEar(
    ag.EarSide ?? ag.earSide,
    audConditions,
    fallbackEar,
    onUnrecognized,
  )
  const points = asArray(speechPointsRaw(ag, pointsKey))
    .map(mapSpeechPoint)
    .filter((p): p is SpeechPoint => p != null)
  if (points.length === 0) return null
  return {
    earSide: tone.earSide,
    stimulusOutput: tone.stimulusOutput,
    transducer: tone.transducer,
    hearingInstrumentCondition: hearingConditionFromAudMeasurementConditions(audConditions),
    conditions: audConditions ?? undefined,
    points,
  }
}

export function mapSpeechSections(
  sections: unknown[],
  pointsKey: string | readonly string[],
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): z.infer<typeof audgSpeechSectionV1Schema>[] {
  const out: z.infer<typeof audgSpeechSectionV1Schema>[] = []
  for (const ag of sections) {
    const section = speechSectionFromElement(ag, pointsKey, fallbackEar, onUnrecognized)
    if (section != null) out.push(section)
  }
  return out
}
