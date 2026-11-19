import { canonicalizeTonePointStatus, isToneThreshold } from '@quiver/types'
import { retainHimsaWeberAndMasking } from './audgWeberMasking'
import { retainHimsaComfortLevels } from './audgComfortLevels'
import { isRecord } from './guards'
import type { EarSideKey } from './sunoEarSide'
import {
  earFromHimsaSide,
  isAidedHearingInstrumentCondition,
  type AudgDataV1,
} from './sunoNoahHimsaProjections'
import { decodePrivateBlobString } from './sunoNoahXmlDecode'
import type { LoggedNoahParseRejection } from '../noahEs/noahParseRejection'
import {
  audgEarSideFromHimsaText,
  classifyStimulusSignalOutput,
  readStimulusDbWeighting,
  stimulusDbWeightingRaw,
  type UnrecognizedTokenLog,
} from './stimulusSignalOutput'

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

function findPuretoneExam(parsed: Record<string, unknown>): Record<string, unknown> | null {
  if (isRecord(parsed.PuretoneAudiometryExam)) return parsed.PuretoneAudiometryExam
  const wrapper = parsed.PrivateDataAudiogram_Rev5 ?? parsed.PrivateDataAudiogram
  if (isRecord(wrapper) && isRecord(wrapper.PuretoneAudiometryExam)) {
    return wrapper.PuretoneAudiometryExam
  }
  for (const value of Object.values(parsed)) {
    if (isRecord(value) && isRecord(value.PuretoneAudiometryExam)) {
      return value.PuretoneAudiometryExam
    }
  }
  return null
}

export function projectAudgFromPrivateData(
  parsed: Record<string, unknown>,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgDataV1 | null {
  const exam = findPuretoneExam(parsed)
  if (exam == null) return null

  const tracesBlock = isRecord(exam.Traces) ? exam.Traces : {}
  const traces = asArray(tracesBlock.PuretoneAudiometry_Trace)
  const ears = traces
    .map((trace) => {
      if (!isRecord(trace)) return null
      const params = isRecord(trace.Parameters) ? trace.Parameters : {}
      const classified = classifyStimulusSignalOutput(params.StimulusOutput, onUnrecognized)
      const weighting = readStimulusDbWeighting(stimulusDbWeightingRaw(params), onUnrecognized)
      const earSide =
        classified.earSide ??
        audgEarSideFromHimsaText(params.StimulusSide) ??
        earFromHimsaSide(params.StimulusSide, 'unknown')
      const stimulusOutput = classified.stimulusOutput
      const pointsContainer = isRecord(trace.Points) ? trace.Points : trace
      const pointsRaw = asArray(pointsContainer.PuretoneAudiometry_Point ?? pointsContainer.Point)
      const tonePoints = pointsRaw
        .map((pt) => {
          if (!isRecord(pt)) return null
          const freq = parseNum(pt.StimulusFrequency ?? pt.Frequency)
          const level = parseNum(pt.StimulusDBLevel ?? pt.StimulusLevel ?? pt.Level)
          if (freq == null || level == null) return null
          const noResponse = parseBool(pt.NoResponse) ?? false
          const maskingLevelDb = parseNum(pt.MaskingDBLevel ?? pt.MaskingLevel)
          return {
            frequencyHz: freq,
            levelDb: level,
            levelUnit: weighting.levelUnit,
            status: canonicalizeTonePointStatus(noResponse ? 'NoResponse' : 'Normal'),
            masked: parseBool(pt.Masked) ?? false,
            maskingLevelDb: maskingLevelDb ?? undefined,
          }
        })
        .filter((p): p is NonNullable<typeof p> => p != null)

      if (tonePoints.length === 0) return null

      return {
        earSide,
        stimulusOutput,
        transducer: classified.transducer,
        hearingInstrumentCondition:
          typeof params.HACondition === 'string' ? params.HACondition : undefined,
        tonePoints,
      }
    })
    .filter((e): e is NonNullable<typeof e> => e != null)

  if (ears.length === 0) return null

  const calibration =
    typeof exam.DeviceCalibrationDate === 'string' ? exam.DeviceCalibrationDate : undefined

  return {
    noahStandardVersion: '500',
    projectionSource: 'private_blob',
    audiometer: calibration != null ? { lastCalibration: calibration } : undefined,
    ears,
  }
}

export function scoreAudgProjection(audg: AudgDataV1 | null): number {
  if (audg == null) return -1
  let score = 0
  for (const ear of audg.ears) {
    if (ear.earSide !== 'unknown') score += 10
    if (ear.stimulusOutput != null) score += 5
    if (ear.tonePoints.length > 0) score += 1
  }
  const speechCount = (audg.speechDiscrimination?.length ?? 0) + (audg.speechReception?.length ?? 0)
  score += speechCount * 3
  if (audg.ears.some((e) => e.stimulusOutput === 'BC')) score += 8
  return score
}

function mergeAudgProjections(himsa: AudgDataV1, fromPrivate: AudgDataV1): AudgDataV1 {
  const earKey = (e: AudgDataV1['ears'][number]) =>
    `${e.earSide}:${e.stimulusOutput ?? ''}:${e.hearingInstrumentCondition ?? ''}`

  const mergedEars = [...himsa.ears]
  for (const pe of fromPrivate.ears) {
    const idx = mergedEars.findIndex((e) => earKey(e) === earKey(pe))
    if (idx < 0) {
      mergedEars.push(pe)
      continue
    }
    const existing = mergedEars[idx]!
    const toneByFreq = new Map(existing.tonePoints.map((p) => [p.frequencyHz, p]))
    for (const pt of pe.tonePoints) {
      const prev = toneByFreq.get(pt.frequencyHz)
      if (prev == null) {
        toneByFreq.set(pt.frequencyHz, pt)
      } else if (pt.maskingLevelDb != null && prev.maskingLevelDb == null) {
        toneByFreq.set(pt.frequencyHz, { ...prev, maskingLevelDb: pt.maskingLevelDb })
      }
    }
    mergedEars[idx] = {
      ...existing,
      earSide: existing.earSide !== 'unknown' ? existing.earSide : pe.earSide,
      stimulusOutput: existing.stimulusOutput ?? pe.stimulusOutput,
      tonePoints: [...toneByFreq.values()],
    }
  }

  return {
    ...himsa,
    ears: mergedEars,
    speechDiscrimination: himsa.speechDiscrimination ?? fromPrivate.speechDiscrimination,
    speechReception: himsa.speechReception ?? fromPrivate.speechReception,
    uncomfortableLevel: himsa.uncomfortableLevel ?? fromPrivate.uncomfortableLevel,
    ptaAverages: himsa.ptaAverages ?? fromPrivate.ptaAverages,
    audiometer: himsa.audiometer ?? fromPrivate.audiometer,
    projectionSource: 'himsa',
  }
}

export function pickBetterAudg(
  himsa: AudgDataV1 | null,
  fromPrivate: AudgDataV1 | null,
): { audg: AudgDataV1 | null; usedPrivate: boolean } {
  const himsaScore = scoreAudgProjection(himsa)
  const privateScore = scoreAudgProjection(fromPrivate)
  if (himsa != null && fromPrivate != null) {
    if (privateScore > himsaScore) {
      return {
        audg: retainHimsaComfortLevels(retainHimsaWeberAndMasking(fromPrivate, himsa), himsa),
        usedPrivate: true,
      }
    }
    return { audg: mergeAudgProjections(himsa, fromPrivate), usedPrivate: true }
  }
  if (fromPrivate != null && privateScore > himsaScore) {
    return { audg: fromPrivate, usedPrivate: true }
  }
  if (himsa != null) {
    return { audg: { ...himsa, projectionSource: 'himsa' as const }, usedPrivate: false }
  }
  if (fromPrivate != null) {
    return { audg: fromPrivate, usedPrivate: true }
  }
  return { audg: null, usedPrivate: false }
}

export function actionHasPrivateBlob(action: unknown): boolean {
  if (!isRecord(action)) return false
  const detailData = isRecord(action.detail_data) ? action.detail_data : null
  const blob =
    typeof detailData?.privateBlob === 'string'
      ? detailData.privateBlob
      : typeof action.privateBlob === 'string'
        ? action.privateBlob
        : null
  return blob != null && blob.length > 0
}

export function shouldEnrichFromPrivateBlob(audg: AudgDataV1 | null, action: unknown): boolean {
  if (!actionHasPrivateBlob(action)) return false
  if (audg == null) return true
  const allUnknown = audg.ears.length > 0 && audg.ears.every((e) => e.earSide === 'unknown')
  if (allUnknown) return true
  const hasConduction = audg.ears.some((e) => e.stimulusOutput != null)
  if (audg.ears.length > 1 && !hasConduction) return true
  const hasBc = audg.ears.some((e) => e.stimulusOutput === 'BC')
  if (!hasBc) return true
  const hasSpeech =
    (audg.speechDiscrimination?.length ?? 0) + (audg.speechReception?.length ?? 0) > 0
  if (!hasSpeech) return true
  const missingMaskingLevel = audg.ears.some((e) =>
    e.tonePoints.some((p) => p.masked && p.maskingLevelDb == null),
  )
  if (missingMaskingLevel) return true
  return false
}

function applyNonThresholdPoint(
  target: AudgDataV1['ears'][number],
  point: AudgDataV1['ears'][number]['tonePoints'][number],
): void {
  const index = target.tonePoints.findIndex((row) => row.frequencyHz === point.frequencyHz)
  if (index >= 0) {
    const previous = target.tonePoints[index]!
    target.tonePoints[index] = { ...previous, status: point.status }
  } else {
    target.tonePoints.push(point)
  }
}

/**
 * HIMSA non-threshold status wins over a private-blob Normal at the same
 * frequency. Match side, stimulus, and aided versus unaided. With no ear in
 * that aided class, copy the status onto every ear with the same side and
 * stimulus. An undetermined HIMSA stimulus matches only an ear whose stimulus
 * is also undetermined, so it is not applied to an air-conduction ear.
 */
function overlayHimsaNonThresholdStatuses(chosen: AudgDataV1, himsa: AudgDataV1): AudgDataV1 {
  const pending = himsa.ears.flatMap((ear) =>
    ear.tonePoints
      .filter((point) => !isToneThreshold(point.status))
      .map((point) => ({ ear, point })),
  )
  if (pending.length === 0) return chosen

  const ears = chosen.ears.map((ear) => ({ ...ear, tonePoints: [...ear.tonePoints] }))
  for (const { ear: himsaEar, point } of pending) {
    const himsaAided = isAidedHearingInstrumentCondition(himsaEar.hearingInstrumentCondition)
    const sameSideStimulus = ears.filter(
      (ear) => ear.earSide === himsaEar.earSide && ear.stimulusOutput === himsaEar.stimulusOutput,
    )
    const exact = sameSideStimulus.filter(
      (ear) => isAidedHearingInstrumentCondition(ear.hearingInstrumentCondition) === himsaAided,
    )
    const targets = exact.length > 0 ? exact : sameSideStimulus
    if (targets.length === 0) {
      const created: AudgDataV1['ears'][number] = {
        earSide: himsaEar.earSide,
        stimulusOutput: himsaEar.stimulusOutput,
        transducer: himsaEar.transducer,
        hearingInstrumentCondition: himsaEar.hearingInstrumentCondition,
        tonePoints: [],
      }
      ears.push(created)
      applyNonThresholdPoint(created, point)
      continue
    }
    for (const target of targets) {
      applyNonThresholdPoint(target, point)
    }
  }
  return { ...chosen, ears }
}

export function enrichAudgFromPrivateBlob(
  action: unknown,
  himsaAudg: AudgDataV1 | null,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): {
  audg: AudgDataV1 | null
  usedPrivate: boolean
  rejections?: LoggedNoahParseRejection[]
} {
  if (!shouldEnrichFromPrivateBlob(himsaAudg, action)) {
    if (himsaAudg != null) {
      return { audg: { ...himsaAudg, projectionSource: 'himsa' }, usedPrivate: false }
    }
    return { audg: null, usedPrivate: false }
  }
  const decoded = readPrivateBlob(action)
  const rejected = decoded.rejections.length > 0 ? { rejections: decoded.rejections } : {}
  if (decoded.document == null) {
    if (himsaAudg != null) {
      return { audg: { ...himsaAudg, projectionSource: 'himsa' }, usedPrivate: false, ...rejected }
    }
    return { audg: null, usedPrivate: false, ...rejected }
  }
  const parsed = decoded.document
  const privateAudg = projectAudgFromPrivateData(parsed, onUnrecognized)
  const picked = pickBetterAudg(himsaAudg, privateAudg)
  if (himsaAudg == null || picked.audg == null) return picked
  return {
    audg: overlayHimsaNonThresholdStatuses(picked.audg, himsaAudg),
    usedPrivate: picked.usedPrivate,
  }
}

function readPrivateBlob(action: unknown): {
  document: Record<string, unknown> | null
  rejections: LoggedNoahParseRejection[]
} {
  if (!isRecord(action)) return { document: null, rejections: [] }
  const detailData = isRecord(action.detail_data) ? action.detail_data : null
  const privateBlob =
    typeof detailData?.privateBlob === 'string'
      ? detailData.privateBlob
      : typeof action.privateBlob === 'string'
        ? action.privateBlob
        : ''
  if (privateBlob.length === 0) return { document: null, rejections: [] }
  return decodePrivateBlobString(privateBlob)
}

function asMeasureEarSide(side: string | undefined): EarSideKey | null {
  if (side === 'left' || side === 'right') return side
  return null
}

export function deriveMeasureEarSideFromAudg(audg: AudgDataV1): EarSideKey {
  const acEar = audg.ears.find(
    (e) => e.stimulusOutput === 'AC' && asMeasureEarSide(e.earSide) != null,
  )
  const fromAc = asMeasureEarSide(acEar?.earSide)
  if (fromAc != null) return fromAc
  const known = audg.ears.find((e) => asMeasureEarSide(e.earSide) != null)
  const fromKnown = asMeasureEarSide(known?.earSide)
  if (fromKnown != null) return fromKnown
  const speechEar = [...(audg.speechDiscrimination ?? []), ...(audg.speechReception ?? [])].find(
    (s) => asMeasureEarSide(s.earSide) != null,
  )
  return asMeasureEarSide(speechEar?.earSide) ?? 'unknown'
}
