import {
  audgDataV1Schema,
  remsDataV1Schema,
  type AudgDataV1,
  type RemsDataV1,
} from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import { BULLSEYE_FREQUENCIES, type BullseyeFrequency } from './bullseyeConfig'

export type BullseyeEarFreqValues = {
  left: Partial<Record<BullseyeFrequency, number>>
  right: Partial<Record<BullseyeFrequency, number>>
}

export type BullseyeExtractedMeasurements = {
  audiogram: BullseyeEarFreqValues
  targetRem: BullseyeEarFreqValues
  actualRem: BullseyeEarFreqValues
}

function parseAudg(data: unknown): AudgDataV1 | null {
  const parsed = audgDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function parseRems(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function levelAtFrequency(
  points: Array<{ frequencyHz: number; levelDb: number }>,
  freq: BullseyeFrequency,
): number | undefined {
  const exact = points.find((p) => p.frequencyHz === freq)
  if (exact != null) return exact.levelDb
  const close = points.find((p) => Math.abs(p.frequencyHz - freq) < 1)
  return close?.levelDb
}

function extractAudiogramFromAudg(data: unknown): BullseyeEarFreqValues {
  const audg = parseAudg(data)
  const out: BullseyeEarFreqValues = { left: {}, right: {} }
  if (audg == null) return out

  for (const ear of audg.ears) {
    if (ear.earSide !== 'left' && ear.earSide !== 'right') continue
    if (ear.stimulusOutput != null && ear.stimulusOutput !== 'AC') continue
    const side = ear.earSide
    for (const freq of BULLSEYE_FREQUENCIES) {
      const level = levelAtFrequency(ear.tonePoints, freq)
      if (level != null) {
        out[side][freq] = level
      }
    }
  }
  return out
}

function applyRemsToMaps(
  rems: RemsDataV1,
  targetRem: BullseyeEarFreqValues,
  actualRem: BullseyeEarFreqValues,
): void {
  if (rems.earSide !== 'left' && rems.earSide !== 'right') return
  const side = rems.earSide

  if (rems.targets != null) {
    for (const freq of BULLSEYE_FREQUENCIES) {
      const level = levelAtFrequency(rems.targets, freq)
      if (level != null) {
        targetRem[side][freq] = level
      }
    }
  }

  const actualCurve =
    rems.curves.find((c) => c.kind === 'aided') ?? rems.curves.find((c) => c.points.length > 0)
  if (actualCurve != null) {
    for (const freq of BULLSEYE_FREQUENCIES) {
      const level = levelAtFrequency(actualCurve.points, freq)
      if (level != null) {
        actualRem[side][freq] = level
      }
    }
  }
}

function extractRemEarMaps(remsList: RemsDataV1[]): {
  targetRem: BullseyeEarFreqValues
  actualRem: BullseyeEarFreqValues
} {
  const targetRem: BullseyeEarFreqValues = { left: {}, right: {} }
  const actualRem: BullseyeEarFreqValues = { left: {}, right: {} }

  for (const rems of remsList) {
    applyRemsToMaps(rems, targetRem, actualRem)
  }

  return { targetRem, actualRem }
}

export function extractBullseyeMeasurements(
  audgData: unknown,
  remsDataList: unknown[],
): BullseyeExtractedMeasurements | null {
  const audiogram = extractAudiogramFromAudg(audgData)
  const remsList = remsDataList.map(parseRems).filter((r): r is RemsDataV1 => r != null)
  if (remsList.length === 0) return null

  const { targetRem, actualRem } = extractRemEarMaps(remsList)

  const hasRemData =
    Object.keys(targetRem.left).length +
      Object.keys(targetRem.right).length +
      Object.keys(actualRem.left).length +
      Object.keys(actualRem.right).length >
    0
  if (!hasRemData) return null

  return { audiogram, targetRem, actualRem }
}

export function toEarFreqMap(values: BullseyeEarFreqValues): {
  left: Record<string, number | null>
  right: Record<string, number | null>
} {
  const left: Record<string, number | null> = {}
  const right: Record<string, number | null> = {}
  for (const freq of BULLSEYE_FREQUENCIES) {
    const key = String(freq)
    left[key] = values.left[freq] ?? null
    right[key] = values.right[freq] ?? null
  }
  return { left, right }
}

function mapToEarFreqValues(map: {
  left: Record<string, number | null>
  right: Record<string, number | null>
}): BullseyeEarFreqValues {
  const out: BullseyeEarFreqValues = { left: {}, right: {} }
  for (const freq of BULLSEYE_FREQUENCIES) {
    const key = String(freq)
    const leftVal = map.left[key]
    const rightVal = map.right[key]
    if (leftVal != null && Number.isFinite(leftVal)) out.left[freq] = leftVal
    if (rightVal != null && Number.isFinite(rightVal)) out.right[freq] = rightVal
  }
  return out
}

export function earFreqMapsToMeasurements(maps: {
  audiogram: { left: Record<string, number | null>; right: Record<string, number | null> }
  targetRem: { left: Record<string, number | null>; right: Record<string, number | null> }
  actualRem: { left: Record<string, number | null>; right: Record<string, number | null> }
}): BullseyeExtractedMeasurements {
  return {
    audiogram: mapToEarFreqValues(maps.audiogram),
    targetRem: mapToEarFreqValues(maps.targetRem),
    actualRem: mapToEarFreqValues(maps.actualRem),
  }
}
