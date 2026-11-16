import {
  hearingLevelDb,
  isAcScoringEar,
  toneThresholdPoints,
  type ArrowSpeechIndexBandSource,
} from '@quiver/types'

import {
  SII_OCTAVE_FREQUENCIES,
  ASI_INPUT_LEVEL_DB_SPL,
  type SiiOctaveFrequency,
} from './asiConfig'
import { SII_THIRD_OCTAVE_FREQUENCIES } from './asiThirdOctaveConfig'
import { resolveLevelAtFrequency, type FreqLevelPoint } from './asiInterpolation'
import {
  audgDataV1Schema,
  remsDataV1Schema,
  type AudgDataV1,
  type RemsDataV1,
} from '../../cdr/adapters/suno/sunoNoahHimsaProjections'
import {
  gainModeActualAtFrequency,
  resolveRemsForBullseye,
} from '../../cdr/adapters/suno/remTargetSpl'
import type { BullseyeTargetProvenance } from '@quiver/types'
import type { AsiEarSourcedFreqValues, AsiExtractedMeasurements } from './asiEngine'

function parseAudg(data: unknown): AudgDataV1 | null {
  const parsed = audgDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function parseRems(data: unknown): RemsDataV1 | null {
  const parsed = remsDataV1Schema.safeParse(data)
  return parsed.success ? parsed.data : null
}

function emptySourcedEarMap(): AsiEarSourcedFreqValues {
  return { left: {}, right: {} }
}

function tonePointsToFreqLevels(
  points: Array<{ frequencyHz: number; levelDb: number; levelUnit?: 'hl' | 'spl' | 'unknown' }>,
): FreqLevelPoint[] {
  const out: FreqLevelPoint[] = []
  for (const point of points) {
    const level = hearingLevelDb(point)
    if (level == null) continue
    out.push({ frequencyHz: point.frequencyHz, levelDb: level })
  }
  return out
}

function extractAudiogramAtFrequencies(
  data: unknown,
  frequencies: readonly number[],
): AsiEarSourcedFreqValues {
  const audg = parseAudg(data)
  const out = emptySourcedEarMap()
  if (audg == null) return out

  for (const ear of audg.ears) {
    if (!isAcScoringEar(ear)) continue
    const side = ear.earSide
    const points = tonePointsToFreqLevels(toneThresholdPoints(ear.tonePoints))
    for (const freq of frequencies) {
      const resolved = resolveLevelAtFrequency(points, freq)
      if (resolved.valueDb != null) {
        out[side][freq] = { valueDb: resolved.valueDb, source: resolved.source }
      }
    }
  }
  return out
}

function remPointsToFreqLevels(
  points: Array<{ frequencyHz: number; levelDb: number }>,
): FreqLevelPoint[] {
  return points.map((p) => ({ frequencyHz: p.frequencyHz, levelDb: p.levelDb }))
}

function buildActualReigPoints(
  resolved: ReturnType<typeof resolveRemsForBullseye>,
): FreqLevelPoint[] {
  const freqs = new Set<number>()
  for (const curve of [resolved.aidedCurve, resolved.unaidedCurve, resolved.insertionCurve]) {
    if (curve == null) continue
    for (const pt of curve.points) {
      freqs.add(pt.frequencyHz)
    }
  }
  const out: FreqLevelPoint[] = []
  for (const freq of freqs) {
    const reig = gainModeActualAtFrequency(resolved, freq)
    if (reig != null) {
      out.push({ frequencyHz: freq, levelDb: reig })
    }
  }
  return out
}

function resolveRemGainAtFrequency(
  resolved: ReturnType<typeof resolveRemsForBullseye>,
  freq: number,
  mode: 'target' | 'actual',
): { valueDb: number | null; source: ArrowSpeechIndexBandSource } {
  if (mode === 'target') {
    return resolveLevelAtFrequency(remPointsToFreqLevels(resolved.targetGains), freq)
  }
  return resolveLevelAtFrequency(buildActualReigPoints(resolved), freq)
}

function applyRemsToMaps(
  rems: RemsDataV1,
  frequencies: readonly number[],
  targetRem: AsiEarSourcedFreqValues,
  actualRem: AsiEarSourcedFreqValues,
): void {
  if (rems.earSide !== 'left' && rems.earSide !== 'right') return
  const side = rems.earSide
  const resolved = resolveRemsForBullseye(rems, ASI_INPUT_LEVEL_DB_SPL)

  for (const freq of frequencies) {
    const target = resolveRemGainAtFrequency(resolved, freq, 'target')
    if (target.valueDb != null) {
      targetRem[side][freq] = { valueDb: target.valueDb, source: target.source }
    }
    const actual = resolveRemGainAtFrequency(resolved, freq, 'actual')
    if (actual.valueDb != null) {
      actualRem[side][freq] = { valueDb: actual.valueDb, source: actual.source }
    }
  }
}

function extractRemEarMaps(
  remsList: RemsDataV1[],
  frequencies: readonly number[],
): {
  targetRem: AsiEarSourcedFreqValues
  actualRem: AsiEarSourcedFreqValues
  signalLevelDbSpl: number
} {
  const targetRem = emptySourcedEarMap()
  const actualRem = emptySourcedEarMap()
  let signalLevelDbSpl = ASI_INPUT_LEVEL_DB_SPL

  for (const rems of remsList) {
    applyRemsToMaps(rems, frequencies, targetRem, actualRem)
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
  const audiogramPrimary = extractAudiogramAtFrequencies(audgData, SII_THIRD_OCTAVE_FREQUENCIES)
  const audiogramStrict = extractAudiogramAtFrequencies(audgData, SII_OCTAVE_FREQUENCIES)
  const remsList = remsDataList.map(parseRems).filter((r): r is RemsDataV1 => r != null)

  const primaryRem =
    remsList.length > 0
      ? extractRemEarMaps(remsList, SII_THIRD_OCTAVE_FREQUENCIES)
      : {
          targetRem: emptySourcedEarMap(),
          actualRem: emptySourcedEarMap(),
          signalLevelDbSpl: ASI_INPUT_LEVEL_DB_SPL,
        }

  const strictRem =
    remsList.length > 0
      ? extractRemEarMaps(remsList, SII_OCTAVE_FREQUENCIES)
      : {
          targetRem: emptySourcedEarMap(),
          actualRem: emptySourcedEarMap(),
          signalLevelDbSpl: ASI_INPUT_LEVEL_DB_SPL,
        }

  return {
    audiogramPrimary,
    audiogramStrict,
    targetRemPrimary: primaryRem.targetRem,
    targetRemStrict: strictRem.targetRem,
    actualRemPrimary: primaryRem.actualRem,
    actualRemStrict: strictRem.actualRem,
    signalLevelDbSpl: primaryRem.signalLevelDbSpl,
    ...(options?.targetProvenance != null ? {} : {}),
  }
}

export function toAsiEarFreqMap(
  values: AsiEarSourcedFreqValues,
  frequencies: readonly number[],
): {
  left: Record<string, number | null>
  right: Record<string, number | null>
} {
  const left: Record<string, number | null> = {}
  const right: Record<string, number | null> = {}
  for (const freq of frequencies) {
    const key = String(freq)
    left[key] = values.left[freq]?.valueDb ?? null
    right[key] = values.right[freq]?.valueDb ?? null
  }
  return { left, right }
}

export function toAsiEarSourceMap(
  values: AsiEarSourcedFreqValues,
  frequencies: readonly number[],
): {
  left: Record<string, ArrowSpeechIndexBandSource>
  right: Record<string, ArrowSpeechIndexBandSource>
} {
  const left: Record<string, ArrowSpeechIndexBandSource> = {}
  const right: Record<string, ArrowSpeechIndexBandSource> = {}
  for (const freq of frequencies) {
    const key = String(freq)
    left[key] = values.left[freq]?.source ?? 'missing'
    right[key] = values.right[freq]?.source ?? 'missing'
  }
  return { left, right }
}

export { SII_OCTAVE_FREQUENCIES, SII_THIRD_OCTAVE_FREQUENCIES }
export type { SiiOctaveFrequency }

export {
  mergeTargetGainsFromFallback,
  remsHasTargetGains,
  resolveRemsWithTargetFallback,
  selectedMeasuresLackTargets,
  type RemMeasureRef,
} from '../bullseye/bullseyeMeasureExtract'
