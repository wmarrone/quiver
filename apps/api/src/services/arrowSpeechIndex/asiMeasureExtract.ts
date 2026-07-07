import {
  SII_OCTAVE_FREQUENCIES,
  ASI_INPUT_LEVEL_DB_SPL,
  type SiiOctaveFrequency,
} from './asiConfig'
import {
  audgDataV1Schema,
  remsDataV1Schema,
  type AudgDataV1,
  type RemsDataV1,
} from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import {
  gainModeActualAtFrequency,
  levelAtRemFrequency,
  resolveRemsForBullseye,
} from '../../cdr/adapters/suno/remTargetSpl'
import type { BullseyeTargetProvenance } from '@quiver/types'
import type { AsiEarFreqValues, AsiExtractedMeasurements } from './asiEngine'

function parseAudg(data: unknown): AudgDataV1 | null {
  const parsed = audgDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function parseRems(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function levelAtSiiFrequency(
  points: Array<{ frequencyHz: number; levelDb: number }>,
  freq: SiiOctaveFrequency,
): number | undefined {
  return levelAtRemFrequency(points, freq)
}

function extractAudiogramFromAudg(data: unknown): AsiEarFreqValues {
  const audg = parseAudg(data)
  const out: AsiEarFreqValues = { left: {}, right: {} }
  if (audg == null) return out

  for (const ear of audg.ears) {
    if (ear.earSide !== 'left' && ear.earSide !== 'right') continue
    if (ear.stimulusOutput != null && ear.stimulusOutput !== 'AC') continue
    const side = ear.earSide
    for (const freq of SII_OCTAVE_FREQUENCIES) {
      const level = levelAtSiiFrequency(ear.tonePoints, freq)
      if (level != null) {
        out[side][freq] = level
      }
    }
  }
  return out
}

function applyRemsToMaps(
  rems: RemsDataV1,
  targetRem: AsiEarFreqValues,
  actualRem: AsiEarFreqValues,
): void {
  if (rems.earSide !== 'left' && rems.earSide !== 'right') return
  const side = rems.earSide
  const resolved = resolveRemsForBullseye(rems, ASI_INPUT_LEVEL_DB_SPL)

  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const targetLevel = levelAtRemFrequency(resolved.targetGains, freq)
    if (targetLevel != null) {
      targetRem[side][freq] = targetLevel
    }
    const actualLevel = gainModeActualAtFrequency(resolved, freq)
    if (actualLevel != null) {
      actualRem[side][freq] = actualLevel
    }
  }
}

function extractRemEarMaps(remsList: RemsDataV1[]): {
  targetRem: AsiEarFreqValues
  actualRem: AsiEarFreqValues
  signalLevelDbSpl: number
} {
  const targetRem: AsiEarFreqValues = { left: {}, right: {} }
  const actualRem: AsiEarFreqValues = { left: {}, right: {} }
  let signalLevelDbSpl = ASI_INPUT_LEVEL_DB_SPL

  for (const rems of remsList) {
    applyRemsToMaps(rems, targetRem, actualRem)
    const resolved = resolveRemsForBullseye(rems, ASI_INPUT_LEVEL_DB_SPL)
    signalLevelDbSpl = resolved.signalLevelDbSpl
  }

  return { targetRem, actualRem, signalLevelDbSpl }
}

export function extractAsiMeasurements(
  audgData: unknown,
  remsDataList: unknown[],
  options?: { targetProvenance?: BullseyeTargetProvenance },
): AsiExtractedMeasurements {
  const audiogram = extractAudiogramFromAudg(audgData)
  const remsList = remsDataList.map(parseRems).filter((r): r is RemsDataV1 => r != null)

  const { targetRem, actualRem, signalLevelDbSpl } =
    remsList.length > 0
      ? extractRemEarMaps(remsList)
      : {
          targetRem: { left: {}, right: {} } as AsiEarFreqValues,
          actualRem: { left: {}, right: {} } as AsiEarFreqValues,
          signalLevelDbSpl: ASI_INPUT_LEVEL_DB_SPL,
        }

  return {
    audiogram,
    targetRem,
    actualRem,
    signalLevelDbSpl,
    ...(options?.targetProvenance != null ? {} : {}),
  }
}

export function toAsiEarFreqMap(values: AsiEarFreqValues): {
  left: Record<string, number | null>
  right: Record<string, number | null>
} {
  const left: Record<string, number | null> = {}
  const right: Record<string, number | null> = {}
  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const key = String(freq)
    left[key] = values.left[freq] ?? null
    right[key] = values.right[freq] ?? null
  }
  return { left, right }
}

export {
  mergeTargetGainsFromFallback,
  remsHasTargetGains,
  resolveRemsWithTargetFallback,
  selectedMeasuresLackTargets,
  type RemMeasureRef,
} from '../bullseye/bullseyeMeasureExtract'
