import { z } from 'zod'
import { isRecord } from './guards'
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

export const audgStimulusOutputSchema = z.enum(['AC', 'BC', 'OTHER'])

export const audgEarV1Schema = z.object({
  earSide: z.enum(['left', 'right', 'unknown']),
  stimulusOutput: audgStimulusOutputSchema.optional(),
  hearingInstrumentCondition: z.string().optional(),
  conditions: z.record(z.string(), z.unknown()).optional(),
  tonePoints: z.array(
    z.object({
      frequencyHz: z.number(),
      levelDb: z.number(),
      status: z.string(),
      masked: z.boolean(),
    }),
  ),
})

export const audgDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  projectionSource: z.enum(['himsa', 'private_blob']).optional(),
  audiometer: z
    .object({
      makeModel: z.string().optional(),
      serialNumber: z.string().optional(),
      lastCalibration: z.string().optional(),
    })
    .optional(),
  ears: z.array(audgEarV1Schema),
})

export const remsDataV1Schema = z.object({
  noahStandardVersion: z.string(),
  earSide: z.enum(['left', 'right', 'unknown']),
  targets: z.array(z.object({ frequencyHz: z.number(), levelDb: z.number() })).optional(),
  curves: z.array(
    z.object({
      kind: z.enum(['aided', 'unaided', 'occluded', 'insertion', 'other']),
      points: z.array(z.object({ frequencyHz: z.number(), levelDb: z.number() })),
    }),
  ),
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

export type AudgDataV1 = z.infer<typeof audgDataV1Schema>
export type RemsDataV1 = z.infer<typeof remsDataV1Schema>
export type TympDataV1 = z.infer<typeof tympDataV1Schema>
export type SpchDataV1 = z.infer<typeof spchDataV1Schema>
export type UslgDataV1 = z.infer<typeof uslgDataV1Schema>

export function earFromHimsaSide(side: unknown, fallback: EarSideKey): EarSideKey {
  if (typeof side !== 'string') return fallback
  const lower = side.toLowerCase()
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

function stimulusOutputFromAudMeasurementConditions(
  conditions: Record<string, unknown> | null,
): 'AC' | 'BC' | 'OTHER' | undefined {
  if (conditions == null) return undefined
  const output =
    typeof conditions.StimulusSignalOutput === 'string'
      ? conditions.StimulusSignalOutput
      : typeof conditions.stimulusSignalOutput === 'string'
        ? conditions.stimulusSignalOutput
        : ''
  const lower = output.toLowerCase()
  if (lower.includes('bone') || lower.includes('bc')) return 'BC'
  if (
    lower.includes('phone') ||
    lower.includes('insert') ||
    lower.includes('earphone') ||
    lower.includes('ac')
  ) {
    return 'AC'
  }
  if (output.length > 0) return 'OTHER'
  return undefined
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

export function projectAudgFromHimsa(
  normalized: Record<string, unknown>,
  fallbackEar: EarSideKey,
): AudgDataV1 | null {
  const std = normalized.HIMSAAudiometricStandard
  if (!isRecord(std)) return null
  const version = typeof std['@Version'] === 'string' ? std['@Version'] : '500'
  const notes = isRecord(std.ToneNotes) ? std.ToneNotes : null
  const audiograms = asArray(std.ToneThresholdAudiogram)
  const ears = audiograms.map((ag) => {
    if (!isRecord(ag)) {
      return { earSide: fallbackEar, tonePoints: [] }
    }
    const audConditions = isRecord(ag.AudMeasurementConditions) ? ag.AudMeasurementConditions : null
    const earSide = earFromHimsaSide(
      ag.EarSide ?? ag.earSide,
      earSideFromAudMeasurementConditions(audConditions, fallbackEar),
    )
    const pointsRaw = asArray(ag.TonePoints ?? ag.TonePoint)
    const tonePoints = pointsRaw
      .map((pt) => {
        if (!isRecord(pt)) return null
        const freq = parseNum(pt.StimulusFrequency ?? pt.Frequency)
        const level = parseNum(pt.StimulusLevel ?? pt.Level)
        if (freq == null || level == null) return null
        const maskedField = parseBool(pt.Masked)
        const maskingFreq = parseNum(pt.MaskingFrequency)
        return {
          frequencyHz: freq,
          levelDb: level,
          status: typeof pt.TonePointStatus === 'string' ? pt.TonePointStatus : 'Unknown',
          masked: maskedField ?? (maskingFreq != null && maskingFreq === freq && maskingFreq > 0),
        }
      })
      .filter((p): p is NonNullable<typeof p> => p != null)
    return {
      earSide,
      stimulusOutput: stimulusOutputFromAudMeasurementConditions(audConditions),
      hearingInstrumentCondition:
        typeof ag.HearingInstrumentCondition === 'string'
          ? ag.HearingInstrumentCondition
          : hearingConditionFromAudMeasurementConditions(audConditions),
      conditions: audConditions ?? undefined,
      tonePoints,
    }
  })
  if (ears.length === 0) return null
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
  }
}

function classifyRemCurve(name: string): 'aided' | 'unaided' | 'occluded' | 'insertion' | 'other' {
  const lower = name.toLowerCase()
  if (lower.includes('aided')) return 'aided'
  if (lower.includes('unaided')) return 'unaided'
  if (lower.includes('occlud')) return 'occluded'
  if (lower.includes('insertion')) return 'insertion'
  return 'other'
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
  for (const [key, value] of Object.entries(red)) {
    if (!key.startsWith('RealEar')) continue
    const responses = asArray(value)
    for (const resp of responses) {
      if (!isRecord(resp)) continue
      const pointsRaw = asArray(resp.Point ?? resp.Target)
      const points = pointsRaw
        .map((pt) => {
          if (!isRecord(pt)) return null
          const freq = parseNum(pt.Frequency ?? pt.TargetFrequency)
          const level = parseNum(pt.Output ?? pt.TargetGain ?? pt.Input)
          if (freq == null || level == null) return null
          return { frequencyHz: freq, levelDb: level }
        })
        .filter((p): p is NonNullable<typeof p> => p != null)
      if (points.length > 0) {
        curves.push({ kind: classifyRemCurve(key), points })
      }
    }
  }
  const targetsRaw = isRecord(red.Targets) ? asArray(red.Targets.Target ?? red.Targets) : []
  const targets = targetsRaw
    .map((t) => {
      if (!isRecord(t)) return null
      const freq = parseNum(t.TargetFrequency ?? t.Frequency)
      const level = parseNum(t.TargetGain ?? t.Level)
      if (freq == null || level == null) return null
      return { frequencyHz: freq, levelDb: level }
    })
    .filter((p): p is NonNullable<typeof p> => p != null)
  if (curves.length === 0 && targets.length === 0) return null
  return {
    noahStandardVersion: version,
    earSide,
    targets: targets.length > 0 ? targets : undefined,
    curves,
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

  return {
    examType,
    earSide,
    lists,
    material,
    device,
    payloadStatus,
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
