import type { AudgDataV1 } from '@quiver/types'
import { mapAudiogramEarSections, mapSpeechSections } from './audgSectionMap'
import type { UnrecognizedTokenLog } from './stimulusSignalOutput'
import type { EarSideKey } from './sunoEarSide'

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value == null) return []
  return Array.isArray(value) ? value : [value]
}

export type HimsaComfortLevels = {
  mostComfortableLevel?: AudgDataV1['mostComfortableLevel']
  speechMostComfortableLevel?: AudgDataV1['speechMostComfortableLevel']
  speechUncomfortableLevel?: AudgDataV1['speechUncomfortableLevel']
}

const SPEECH_MCL_POINT_KEYS = ['SpeechMostComfortablePoint', 'SpeechMostComfortablePoints'] as const
const SPEECH_UCL_POINT_KEYS = ['SpeechUncomfortablePoint', 'SpeechUncomfortablePoints'] as const

/**
 * Tone MCL, speech MCL, and speech UCL. Absent or empty sections omit the key.
 * A speech section uses the first present point alias.
 */
export function mapComfortLevels(
  std: Record<string, unknown>,
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): HimsaComfortLevels {
  const mostComfortableLevel = mapAudiogramEarSections(
    asArray(std.MostComfortableLevel),
    fallbackEar,
    onUnrecognized,
  )
  const speechMostComfortableLevel = mapSpeechSections(
    asArray(std.SpeechMostComfortableLevel),
    SPEECH_MCL_POINT_KEYS,
    fallbackEar,
    onUnrecognized,
  )
  const speechUncomfortableLevel = mapSpeechSections(
    asArray(std.SpeechUncomfortableLevel),
    SPEECH_UCL_POINT_KEYS,
    fallbackEar,
    onUnrecognized,
  )
  return {
    ...(mostComfortableLevel.length > 0 ? { mostComfortableLevel } : {}),
    ...(speechMostComfortableLevel.length > 0 ? { speechMostComfortableLevel } : {}),
    ...(speechUncomfortableLevel.length > 0 ? { speechUncomfortableLevel } : {}),
  }
}

/**
 * When the private projection wins, keep HIMSA comfort sections that the
 * private object omitted. Does not score any of the three collections.
 */
export function retainHimsaComfortLevels(chosen: AudgDataV1, himsa: AudgDataV1 | null): AudgDataV1 {
  if (himsa == null) return chosen
  const mostComfortableLevel = chosen.mostComfortableLevel ?? himsa.mostComfortableLevel
  const speechMostComfortableLevel =
    chosen.speechMostComfortableLevel ?? himsa.speechMostComfortableLevel
  const speechUncomfortableLevel = chosen.speechUncomfortableLevel ?? himsa.speechUncomfortableLevel
  if (
    mostComfortableLevel === chosen.mostComfortableLevel &&
    speechMostComfortableLevel === chosen.speechMostComfortableLevel &&
    speechUncomfortableLevel === chosen.speechUncomfortableLevel
  ) {
    return chosen
  }
  return {
    ...chosen,
    ...(mostComfortableLevel != null ? { mostComfortableLevel } : {}),
    ...(speechMostComfortableLevel != null ? { speechMostComfortableLevel } : {}),
    ...(speechUncomfortableLevel != null ? { speechUncomfortableLevel } : {}),
  }
}
