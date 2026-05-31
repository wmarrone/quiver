import {
  BULLSEYE_FREQUENCIES,
  BULLSEYE_INPUT_LEVEL_DB_SPL,
  type BullseyeFrequency,
} from './bullseyeConfig'
import {
  audgDataV1Schema,
  remsDataV1Schema,
  type AudgDataV1,
  type RemsDataV1,
} from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import {
  gainModeActualAtFrequency,
  levelAtFrequency,
  resolveRemsForBullseye,
} from '../../cdr/adapters/suno/remTargetSpl'

export type BullseyeEarFreqValues = {
  left: Partial<Record<BullseyeFrequency, number>>
  right: Partial<Record<BullseyeFrequency, number>>
}

export type BullseyeRemUnit = 'spl' | 'gain'

export type BullseyeExtractedMeasurements = {
  audiogram: BullseyeEarFreqValues
  targetRem: BullseyeEarFreqValues
  actualRem: BullseyeEarFreqValues
  targetRemUnit: BullseyeRemUnit
  signalLevelDbSpl: number
}

function parseAudg(data: unknown): AudgDataV1 | null {
  const parsed = audgDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function parseRems(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function levelAtBullseyeFrequency(
  points: Array<{ frequencyHz: number; levelDb: number }>,
  freq: BullseyeFrequency,
): number | undefined {
  return levelAtFrequency(points, freq)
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
      const level = levelAtBullseyeFrequency(ear.tonePoints, freq)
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
): BullseyeRemUnit {
  if (rems.earSide !== 'left' && rems.earSide !== 'right') return 'spl'
  const side = rems.earSide
  const resolved = resolveRemsForBullseye(rems, BULLSEYE_INPUT_LEVEL_DB_SPL)

  if (resolved.targetMode === 'spl') {
    const splTargets = resolved.targetSpl ?? []
    for (const freq of BULLSEYE_FREQUENCIES) {
      const level = levelAtBullseyeFrequency(splTargets, freq)
      if (level != null) {
        targetRem[side][freq] = level
      }
    }
    const aided = resolved.aidedCurve
    if (aided != null) {
      for (const freq of BULLSEYE_FREQUENCIES) {
        const level = levelAtBullseyeFrequency(aided.points, freq)
        if (level != null) {
          actualRem[side][freq] = level
        }
      }
    }
    return 'spl'
  }

  for (const freq of BULLSEYE_FREQUENCIES) {
    const targetLevel = levelAtBullseyeFrequency(resolved.targetGains, freq)
    if (targetLevel != null) {
      targetRem[side][freq] = targetLevel
    }
    const actualLevel = gainModeActualAtFrequency(resolved, freq)
    if (actualLevel != null) {
      actualRem[side][freq] = actualLevel
    }
  }
  return 'gain'
}

function extractRemEarMaps(remsList: RemsDataV1[]): {
  targetRem: BullseyeEarFreqValues
  actualRem: BullseyeEarFreqValues
  targetRemUnit: BullseyeRemUnit
  signalLevelDbSpl: number
} {
  const targetRem: BullseyeEarFreqValues = { left: {}, right: {} }
  const actualRem: BullseyeEarFreqValues = { left: {}, right: {} }
  let targetRemUnit: BullseyeRemUnit = 'spl'
  let signalLevelDbSpl = BULLSEYE_INPUT_LEVEL_DB_SPL

  for (const rems of remsList) {
    const unit = applyRemsToMaps(rems, targetRem, actualRem)
    targetRemUnit = unit
    const resolved = resolveRemsForBullseye(rems, BULLSEYE_INPUT_LEVEL_DB_SPL)
    signalLevelDbSpl = resolved.signalLevelDbSpl
  }

  return { targetRem, actualRem, targetRemUnit, signalLevelDbSpl }
}

export function extractBullseyeMeasurements(
  audgData: unknown,
  remsDataList: unknown[],
): BullseyeExtractedMeasurements | null {
  const audiogram = extractAudiogramFromAudg(audgData)
  const remsList = remsDataList.map(parseRems).filter((r): r is RemsDataV1 => r != null)
  if (remsList.length === 0) return null

  const { targetRem, actualRem, targetRemUnit, signalLevelDbSpl } = extractRemEarMaps(remsList)

  const hasRemData =
    Object.keys(targetRem.left).length +
      Object.keys(targetRem.right).length +
      Object.keys(actualRem.left).length +
      Object.keys(actualRem.right).length >
    0
  if (!hasRemData) return null

  return { audiogram, targetRem, actualRem, targetRemUnit, signalLevelDbSpl }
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
    targetRemUnit: 'spl',
    signalLevelDbSpl: BULLSEYE_INPUT_LEVEL_DB_SPL,
  }
}
