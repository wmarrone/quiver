import type { BullseyeEarFreqMap, BullseyeMeasurementMaps } from '@quiver/types'

import { ASI_INPUT_LEVEL_DB_SPL, SII_OCTAVE_FREQUENCIES } from './asiConfig'
import type { AsiEarSourcedFreqValues, AsiExtractedMeasurements } from './asiEngine'
import { resolveLevelAtFrequency, type FreqLevelPoint } from './asiInterpolation'
import { SII_THIRD_OCTAVE_FREQUENCIES } from './asiThirdOctaveConfig'

function pointsFromMap(values: Record<string, number | null>): FreqLevelPoint[] {
  return Object.entries(values)
    .filter(
      (entry): entry is [string, number] =>
        entry[1] != null && Number.isFinite(entry[1]) && Number(entry[0]) > 0,
    )
    .map(([frequencyHz, levelDb]) => ({ frequencyHz: Number(frequencyHz), levelDb }))
}

function resolveMapAtFrequencies(
  values: BullseyeEarFreqMap,
  frequencies: readonly number[],
): AsiEarSourcedFreqValues {
  const resolved: AsiEarSourcedFreqValues = { left: {}, right: {} }
  for (const ear of ['left', 'right'] as const) {
    const points = pointsFromMap(values[ear])
    for (const frequencyHz of frequencies) {
      const level = resolveLevelAtFrequency(points, frequencyHz)
      if (level.valueDb != null) {
        resolved[ear][frequencyHz] = { valueDb: level.valueDb, source: level.source }
      }
    }
  }
  return resolved
}

export function asiMeasurementsFromEarFreqMaps(
  maps: BullseyeMeasurementMaps,
): AsiExtractedMeasurements {
  return {
    audiogramPrimary: resolveMapAtFrequencies(maps.audiogram, SII_THIRD_OCTAVE_FREQUENCIES),
    audiogramStrict: resolveMapAtFrequencies(maps.audiogram, SII_OCTAVE_FREQUENCIES),
    targetRemPrimary: resolveMapAtFrequencies(maps.targetRem, SII_THIRD_OCTAVE_FREQUENCIES),
    targetRemStrict: resolveMapAtFrequencies(maps.targetRem, SII_OCTAVE_FREQUENCIES),
    actualRemPrimary: resolveMapAtFrequencies(maps.actualRem, SII_THIRD_OCTAVE_FREQUENCIES),
    actualRemStrict: resolveMapAtFrequencies(maps.actualRem, SII_OCTAVE_FREQUENCIES),
    signalLevelDbSpl: ASI_INPUT_LEVEL_DB_SPL,
  }
}

export function hasAnyTargetRem(maps: BullseyeMeasurementMaps): boolean {
  return (['left', 'right'] as const).some((ear) =>
    Object.values(maps.targetRem[ear]).some((value) => value != null && Number.isFinite(value)),
  )
}
