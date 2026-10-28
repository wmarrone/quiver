import { z } from 'zod'
import {
  audgDataV1Schema,
  audgEarV1Schema,
  audgSpeechPointV1Schema,
  audgSpeechSectionV1Schema,
  audgStimulusOutputSchema,
  canonicalizeTonePointStatus,
  isToneThreshold,
  type AudgDataV1,
  type AudgEarV1,
  type AudgStimulusOutput,
} from '@quiver/types'
import { isRecord } from './guards'
import { mapWeberAndAdditionalMasking } from './audgWeberMasking'
import {
  audgEarSideFromHimsaText,
  classifyStimulusSignalOutput,
  readStimulusDbWeighting,
  stimulusDbWeightingRaw,
  type UnrecognizedTokenLog,
} from './stimulusSignalOutput'
import {
  computeTargetSpl,
  parseSignalLevelDb,
  pickRemTargetsBySignalLevel,
  subsetRemMeasurementConditions,
  type RemPoint,
  type RemTargetsBlock,
} from './remTargetSpl'
import type { EarSideKey } from './sunoEarSide'
import { extractQuickSinFromOtherMeasurementData } from './sunoQuickSinExam'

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

export {
  audgDataV1Schema,
  audgEarV1Schema,
  audgSpeechPointV1Schema,
  audgSpeechSectionV1Schema,
  audgStimulusOutputSchema,
  type AudgDataV1,
  type AudgEarV1,
  type AudgStimulusOutput,
}

const remsPointV1Schema = z.object({
  frequencyHz: z.number(),
  /** Output SPL (legacy / backward compat when only one level stored). */
  levelDb: z.number(),
  inputDb: z.number().optional(),
  outputDb: z.number().optional(),
})

const remsCurveV1Schema = z.object({
  kind: z.enum(['aided', 'unaided', 'occluded', 'insertion', 'other']),
  points: z.array(remsPointV1Schema),
  signalLevelDbSpl: z.number().optional(),
  measurementConditions: z.record(z.string(), z.unknown()).optional(),
})

export const remsDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  earSide: z.enum(['left', 'right', 'unknown']),
  /** @deprecated legacy alias for targetGains */
  targets: z.array(remsPointV1Schema).optional(),
  targetGains: z.array(remsPointV1Schema).optional(),
  targetSpl: z.array(remsPointV1Schema).optional(),
  signalLevelDbSpl: z.number().optional(),
  targetMode: z.enum(['spl', 'gain']).optional(),
  curves: z.array(remsCurveV1Schema),
  measurementConditions: z.record(z.string(), z.unknown()).optional(),
})

export const tympDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  earSide: z.enum(['left', 'right', 'unknown']),
  tympanogram: z.record(z.string(), z.unknown()),
  reflexes: z
    .array(
      z.object({
        frequencyHz: z.number(),
        levelDb: z.number(),
        present: z.boolean(),
      }),
    )
    .optional(),
})

export const spchDataV1Schema = z.object({
  examType: z.enum(['quick_sin', 'speech_audiometry', 'unknown']),
  earSide: z.enum(['left', 'right', 'unknown']),
  lists: z
    .array(
      z.object({
        listNumber: z.number(),
        snrLossDb: z.number().optional(),
      }),
    )
    .optional(),
  material: z.string().optional(),
  device: z
    .object({
      make: z.string().optional(),
      model: z.string().optional(),
      serialNumber: z.string().optional(),
    })
    .optional(),
  payloadStatus: z.enum(['complete', 'partial', 'metadata_only']).optional(),
  sections: z.array(audgSpeechSectionV1Schema).optional(),
})

export const uslgDataV1Schema = z.object({
  description: z.string(),
  payloadStatus: z.enum(['complete', 'metadata_only']),
  usage: z.record(z.string(), z.unknown()).optional(),
  device: z
    .object({
      productName: z.string().optional(),
      serialNumber: z.string().optional(),
      side: z.string().optional(),
    })
    .optional(),
})

export type RemsDataV1 = z.infer<typeof remsDataV1Schema>
export type TympDataV1 = z.infer<typeof tympDataV1Schema>
export type SpchDataV1 = z.infer<typeof spchDataV1Schema>
export type UslgDataV1 = z.infer<typeof uslgDataV1Schema>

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
      const maskingFreq = parseNum(pt.MaskingFrequency)
      const maskingLevelDb = parseNum(pt.MaskingLevel ?? pt.MaskingDBLevel)
      return {
        frequencyHz: freq,
        ...(level != null ? { levelDb: level } : {}),
        ...(levelUnit != null ? { levelUnit } : {}),
        status,
        masked: maskedField ?? (maskingFreq != null && maskingFreq === freq && maskingFreq > 0),
        maskingLevelDb: maskingLevelDb ?? undefined,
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

function mapAudiogramEarSections(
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

function mapSpeechSections(
  sections: unknown[],
  pointsKey: string,
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): z.infer<typeof audgSpeechSectionV1Schema>[] {
  const out: z.infer<typeof audgSpeechSectionV1Schema>[] = []
  for (const ag of sections) {
    if (!isRecord(ag)) continue
    const audConditions = isRecord(ag.AudMeasurementConditions) ? ag.AudMeasurementConditions : null
    const tone = classifiedToneEar(
      ag.EarSide ?? ag.earSide,
      audConditions,
      fallbackEar,
      onUnrecognized,
    )
    const pointsRaw = asArray(ag[pointsKey])
    const points = pointsRaw
      .map((pt) => {
        if (!isRecord(pt)) return null
        const stimulusLevelDb = parseNum(pt.StimulusLevel ?? pt.Level)
        const scorePercent = parseNum(pt.ScorePercent)
        const status =
          typeof pt.SpeechPointStatus === 'string'
            ? pt.SpeechPointStatus
            : typeof pt.TonePointStatus === 'string'
              ? pt.TonePointStatus
              : undefined
        if (stimulusLevelDb == null && scorePercent == null && status == null) return null
        return {
          stimulusLevelDb: stimulusLevelDb ?? undefined,
          scorePercent: scorePercent ?? undefined,
          status,
        }
      })
      .filter((p): p is NonNullable<typeof p> => p != null)
    if (points.length === 0) continue
    out.push({
      earSide: tone.earSide,
      stimulusOutput: tone.stimulusOutput,
      transducer: tone.transducer,
      hearingInstrumentCondition: hearingConditionFromAudMeasurementConditions(audConditions),
      conditions: audConditions ?? undefined,
      points,
    })
  }
  return out
}

function mapPtaAverages(std: Record<string, unknown>): AudgDataV1['ptaAverages'] | undefined {
  const block = std.FrequenciesUsedForToneAverage
  if (!isRecord(block)) return undefined
  const left = asArray(block.LeftEar1 ?? block.leftEar1)
    .map((v) => parseNum(v))
    .filter((n): n is number => n != null)
  const right = asArray(block.RightEar1 ?? block.rightEar1)
    .map((v) => parseNum(v))
    .filter((n): n is number => n != null)
  if (left.length === 0 && right.length === 0) return undefined
  return {
    left: left.length > 0 ? left : undefined,
    right: right.length > 0 ? right : undefined,
  }
}

export function projectAudgFromHimsa(
  normalized: Record<string, unknown>,
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgDataV1 | null {
  const std = normalized.HIMSAAudiometricStandard
  if (!isRecord(std)) return null
  const version = typeof std['@Version'] === 'string' ? std['@Version'] : '500'
  const notes = isRecord(std.ToneNotes) ? std.ToneNotes : null
  const ears = mapAudiogramEarSections(
    asArray(std.ToneThresholdAudiogram),
    fallbackEar,
    onUnrecognized,
  )
  const speechDiscrimination = mapSpeechSections(
    asArray(std.SpeechDiscriminationAudiogram),
    'SpeechDiscriminationPoints',
    fallbackEar,
    onUnrecognized,
  )
  const speechReception = mapSpeechSections(
    asArray(std.SpeechReceptionThresholdAudiogram),
    'SpeechReceptionPoints',
    fallbackEar,
    onUnrecognized,
  )
  const uncomfortableLevel = mapAudiogramEarSections(
    asArray(std.UncomfortableLevel),
    fallbackEar,
    onUnrecognized,
  )
  const ptaAverages = mapPtaAverages(std)
  const weberMasking = mapWeberAndAdditionalMasking(std, onUnrecognized)

  if (
    ears.length === 0 &&
    speechDiscrimination.length === 0 &&
    speechReception.length === 0 &&
    uncomfortableLevel.length === 0 &&
    weberMasking.weber == null &&
    weberMasking.additionalMasking == null
  ) {
    return null
  }

  return {
    noahStandardVersion: version,
    projectionSource: 'himsa',
    audiometer: notes
      ? {
          makeModel:
            typeof notes.AudiometerMakeModel === 'string' ? notes.AudiometerMakeModel : undefined,
          serialNumber:
            typeof notes.AudiometerSerialNumber === 'string'
              ? notes.AudiometerSerialNumber
              : undefined,
          lastCalibration:
            typeof notes.AudiometerLastCalibration === 'string'
              ? notes.AudiometerLastCalibration
              : undefined,
        }
      : undefined,
    ears,
    speechDiscrimination: speechDiscrimination.length > 0 ? speechDiscrimination : undefined,
    speechReception: speechReception.length > 0 ? speechReception : undefined,
    uncomfortableLevel: uncomfortableLevel.length > 0 ? uncomfortableLevel : undefined,
    ptaAverages,
    ...(weberMasking.weber != null ? { weber: weberMasking.weber } : {}),
    ...(weberMasking.additionalMasking != null
      ? { additionalMasking: weberMasking.additionalMasking }
      : {}),
  }
}

function classifyRemCurve(name: string): 'aided' | 'unaided' | 'occluded' | 'insertion' | 'other' {
  const lower = name.toLowerCase()
  if (lower.includes('aided') && !lower.includes('unaided')) return 'aided'
  if (lower.includes('unaided')) return 'unaided'
  if (lower.includes('occlud')) return 'occluded'
  if (lower.includes('insertion')) return 'insertion'
  return 'other'
}

type RemPointLocal = RemPoint

function parseRemTargetPoint(pt: Record<string, unknown>): RemPointLocal | null {
  const freq = parseNum(pt.TargetFrequency ?? pt.Frequency ?? pt.StimulusFrequency)
  const level = parseNum(pt.TargetGain ?? pt.Level ?? pt.Gain)
  if (freq == null || level == null) return null
  return { frequencyHz: freq, levelDb: level }
}

function parseRemResponsePoint(pt: Record<string, unknown>): RemPointLocal | null {
  const freq = parseNum(pt.Frequency ?? pt.StimulusFrequency)
  const inputDb = parseNum(pt.Input)
  const outputDb = parseNum(pt.Output ?? pt.StimulusLevel ?? pt.Level)
  if (freq == null) return null
  if (pt.TargetGain != null && outputDb == null && inputDb == null) return null
  if (outputDb == null && inputDb == null) return null
  const levelDb = outputDb ?? inputDb!
  return {
    frequencyHz: freq,
    levelDb,
    ...(inputDb != null ? { inputDb } : {}),
    ...(outputDb != null ? { outputDb } : {}),
  }
}

function collectRemTargetsFromBlock(wrapper: Record<string, unknown>): RemPointLocal[] {
  return asArray(wrapper.Target ?? wrapper)
    .map((t) => (isRecord(t) ? parseRemTargetPoint(t) : null))
    .filter((p): p is RemPointLocal => p != null)
}

function collectRemTargetBlocks(targetsField: unknown): RemTargetsBlock[] {
  const blocks: RemTargetsBlock[] = []
  if (isRecord(targetsField)) {
    blocks.push({
      signalLevelDbSpl: parseSignalLevelDb(targetsField),
      points: collectRemTargetsFromBlock(targetsField),
    })
    return blocks
  }
  for (const wrapper of asArray(targetsField)) {
    if (!isRecord(wrapper)) continue
    blocks.push({
      signalLevelDbSpl: parseSignalLevelDb(wrapper),
      points: collectRemTargetsFromBlock(wrapper),
    })
  }
  return blocks.filter((b) => b.points.length > 0)
}

export function projectRemsFromHimsa(
  normalized: Record<string, unknown>,
  fallbackEar: EarSideKey,
): RemsDataV1 | null {
  const std = normalized.HIMSARemStandard
  if (!isRecord(std)) return null
  const version = typeof std['@Version'] === 'string' ? std['@Version'] : '500'
  const red = isRecord(std.RealEarData) ? std.RealEarData : null
  if (red == null) return null
  const earSide = earFromHimsaSide(red.EarSide, fallbackEar)
  const curves: RemsDataV1['curves'] = []

  const targetBlocks = collectRemTargetBlocks(red.Targets)
  if (targetBlocks.length === 0 && red.Target != null) {
    targetBlocks.push({
      points: asArray(red.Target)
        .map((t) => (isRecord(t) ? parseRemTargetPoint(t) : null))
        .filter((p): p is RemPointLocal => p != null),
    })
  }

  const preferredLevel = 65
  const selectedTargets = pickRemTargetsBySignalLevel(targetBlocks, preferredLevel)
  const targetGains = selectedTargets?.points ?? []
  const signalLevelDbSpl = selectedTargets?.signalLevelDbSpl

  for (const [key, value] of Object.entries(red)) {
    if (!key.startsWith('RealEar')) continue
    const responses = asArray(value)
    for (const resp of responses) {
      if (!isRecord(resp)) continue
      const conditions = isRecord(resp.MeasurementConditions)
        ? resp.MeasurementConditions
        : undefined
      const responsePts = asArray(resp.Point)
        .map((pt) => (isRecord(pt) ? parseRemResponsePoint(pt) : null))
        .filter((p): p is RemPointLocal => p != null)
      if (responsePts.length > 0) {
        curves.push({
          kind: classifyRemCurve(key),
          points: responsePts,
          signalLevelDbSpl: parseSignalLevelDb(conditions ?? resp),
          measurementConditions: subsetRemMeasurementConditions(conditions),
        })
      }
    }
  }

  const unaidedCurve = curves.find((c) => c.kind === 'unaided')
  const targetSpl =
    targetGains.length > 0 && unaidedCurve != null
      ? computeTargetSpl(targetGains, unaidedCurve.points)
      : undefined
  const targetMode = targetGains.length > 0 ? ('gain' as const) : undefined

  const measurementConditions = isRecord(std.MeasurementConditions)
    ? std.MeasurementConditions
    : isRecord(red.MeasurementConditions)
      ? red.MeasurementConditions
      : undefined

  if (curves.length === 0 && targetGains.length === 0) return null
  return {
    noahStandardVersion: version,
    earSide,
    targetGains: targetGains.length > 0 ? targetGains : undefined,
    targetSpl: targetSpl != null && targetSpl.length > 0 ? targetSpl : undefined,
    signalLevelDbSpl,
    targetMode,
    curves,
    measurementConditions,
  }
}

export function projectTympFromHimsa(
  normalized: Record<string, unknown>,
  fallbackEar: EarSideKey,
): TympDataV1 | null {
  const std =
    normalized.AcousticImpedanceCompleteMeasurement ??
    normalized.HIMSAAdmittanceStandard ??
    normalized.AdmittanceStandard
  if (!isRecord(std)) return null
  const version = typeof std['@Version'] === 'string' ? std['@Version'] : '501'
  const test = isRecord(std.TympanogramTest)
    ? std.TympanogramTest
    : isRecord(std.AdmittanceTest)
      ? std.AdmittanceTest
      : null
  if (test == null || !isRecord(test)) return null
  const earSide = earFromHimsaSide(test.EarSide, fallbackEar)
  const tympanogram: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(test)) {
    if (k === 'EarSide' || k === 'Reflex') continue
    tympanogram[k] = v
  }
  const reflexesRaw = asArray(test.Reflex)
  const reflexes = reflexesRaw
    .map((r) => {
      if (!isRecord(r)) return null
      const freq = parseNum(r.Frequency ?? r.StimulusFrequency)
      const level = parseNum(r.Level ?? r.StimulusLevel)
      if (freq == null || level == null) return null
      return {
        frequencyHz: freq,
        levelDb: level,
        present: parseBool(r.Present ?? r.ReflexPresent) ?? false,
      }
    })
    .filter((p): p is NonNullable<typeof p> => p != null)
  return {
    noahStandardVersion: version,
    earSide,
    tympanogram,
    reflexes: reflexes.length > 0 ? reflexes : undefined,
  }
}

function deviceFromOtherMeasurement(devId: unknown): SpchDataV1['device'] | undefined {
  if (!isRecord(devId)) return undefined
  const make =
    typeof devId.DeviceName === 'string'
      ? devId.DeviceName
      : typeof devId.a_DeviceName === 'string'
        ? devId.a_DeviceName
        : undefined
  const model =
    typeof devId.DeviceModel === 'string'
      ? devId.DeviceModel
      : typeof devId.a_DeviceModel === 'string'
        ? devId.a_DeviceModel
        : undefined
  const serialNumber =
    typeof devId.SerialNumber === 'string'
      ? devId.SerialNumber
      : typeof devId.a_SerialNumber === 'string'
        ? devId.a_SerialNumber
        : undefined
  if (make == null && model == null && serialNumber == null) return undefined
  return { make, model, serialNumber }
}

export function projectSpchFromHimsaAudiogram(
  normalized: Record<string, unknown> | null,
  fallbackEar: EarSideKey,
): Pick<SpchDataV1, 'sections' | 'earSide' | 'payloadStatus' | 'examType'> | null {
  if (normalized == null || !isRecord(normalized.HIMSAAudiometricStandard)) return null
  const std = normalized.HIMSAAudiometricStandard
  const discrimination = mapSpeechSections(
    asArray(std.SpeechDiscriminationAudiogram),
    'SpeechDiscriminationPoints',
    fallbackEar,
  )
  const reception = mapSpeechSections(
    asArray(std.SpeechReceptionThresholdAudiogram),
    'SpeechReceptionPoints',
    fallbackEar,
  )
  const sections = [...discrimination, ...reception]
  if (sections.length === 0) return null
  const sided = sections.find((s) => s.earSide === 'left' || s.earSide === 'right')
  const earSide: EarSideKey =
    sided?.earSide === 'left' || sided?.earSide === 'right' ? sided.earSide : fallbackEar
  return {
    examType: 'speech_audiometry',
    earSide,
    sections,
    payloadStatus: 'complete',
  }
}

export function projectSpchFromVendor(
  normalized: Record<string, unknown> | null,
  fallbackEar: EarSideKey,
  actionDescription: string | null,
): SpchDataV1 {
  const omd = isRecord(normalized?.OtherMeasurementData) ? normalized!.OtherMeasurementData : null
  const root = omd ?? normalized?.QuickSIN_Trace ?? normalized
  let examType: SpchDataV1['examType'] = 'unknown'
  const descLower = (actionDescription ?? '').toLowerCase()
  const testType =
    isRecord(omd) && typeof omd.TestType === 'string' ? omd.TestType.toLowerCase() : ''
  if (
    descLower.includes('quicksin') ||
    testType.includes('quicksin') ||
    (isRecord(root) && (root.QuickSIN_Trace != null || root.Exam != null))
  ) {
    examType = 'quick_sin'
  } else if (descLower.includes('speech')) {
    examType = 'speech_audiometry'
  }

  let earSide = fallbackEar
  let lists: SpchDataV1['lists']
  let material: string | undefined
  let device: SpchDataV1['device']
  let payloadStatus: SpchDataV1['payloadStatus'] = 'metadata_only'

  if (isRecord(root)) {
    payloadStatus = 'partial'
    earSide = earFromHimsaSide(
      root.EarSide ??
        root.earSide ??
        (isRecord(root.DeviceIdentifier) ? root.DeviceIdentifier.a_Side : null),
      fallbackEar,
    )
    device = deviceFromOtherMeasurement(root.DeviceIdentifier)

    const quickSin =
      isRecord(omd) && examType === 'quick_sin'
        ? extractQuickSinFromOtherMeasurementData(omd)
        : isRecord(root)
          ? extractQuickSinFromOtherMeasurementData(root)
          : null
    if (quickSin != null && quickSin.lists.length > 0) {
      payloadStatus = 'complete'
      lists = quickSin.lists
      material = quickSin.material
    }
  }

  const himsa = projectSpchFromHimsaAudiogram(normalized, fallbackEar)
  if (himsa != null && (payloadStatus === 'metadata_only' || payloadStatus === 'partial')) {
    return {
      examType: himsa.examType ?? examType,
      earSide: himsa.earSide,
      lists,
      material,
      device,
      payloadStatus: himsa.payloadStatus,
      sections: himsa.sections,
    }
  }

  return {
    examType,
    earSide,
    lists,
    material,
    device,
    payloadStatus,
    sections: himsa?.sections,
  }
}

export function projectUslgFromMetadata(
  actionDescription: string | null,
  normalized: Record<string, unknown> | null,
): UslgDataV1 {
  const description = actionDescription ?? 'Instrument logging data'
  if (normalized == null || Object.keys(normalized).length === 0) {
    return { description, payloadStatus: 'metadata_only' }
  }
  const usage: Record<string, unknown> = {}
  let device: UslgDataV1['device']
  for (const [k, v] of Object.entries(normalized)) {
    if (k.toLowerCase().includes('hour') || k.toLowerCase().includes('percent')) {
      usage[k] = v
    }
  }
  const sel = normalized.HearingInstrumentSelection
  if (isRecord(sel)) {
    device = {
      productName: typeof sel.InstrumentTypeName === 'string' ? sel.InstrumentTypeName : undefined,
      serialNumber: typeof sel.SerialNumber === 'string' ? sel.SerialNumber : undefined,
    }
  }
  return {
    description,
    payloadStatus: Object.keys(usage).length > 0 || device != null ? 'complete' : 'metadata_only',
    usage: Object.keys(usage).length > 0 ? usage : undefined,
    device,
  }
}

/** True when HA condition indicates aided thresholds (not unaided). */
export function isAidedHearingInstrumentCondition(condition: unknown): boolean {
  if (typeof condition !== 'string') return false
  const normalized = condition
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '')
  if (normalized.length === 0) return false
  if (normalized.includes('UNAIDED')) return false
  return normalized.includes('AIDED')
}

export function extractSerialFromMeasureData(data: Record<string, unknown>): string | null {
  const audg = data as AudgDataV1
  if (audg.audiometer?.serialNumber) return audg.audiometer.serialNumber
  const spch = data as SpchDataV1
  if (spch.device?.serialNumber) return spch.device.serialNumber
  const uslg = data as UslgDataV1
  if (uslg.device?.serialNumber) return uslg.device.serialNumber
  return null
}

export function isAidedMeasure(data: Record<string, unknown>, typeCode: string): boolean {
  if (typeCode === 'REMS' || typeCode === 'USLG') return true
  if (typeCode === 'AUDG') {
    const audg = data as AudgDataV1
    return (
      audg.ears?.some((e) => isAidedHearingInstrumentCondition(e.hearingInstrumentCondition)) ??
      false
    )
  }
  return false
}
