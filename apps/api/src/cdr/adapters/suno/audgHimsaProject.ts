import type { AudgDataV1 } from '@quiver/types'
import { isRecord } from './guards'
import { mapAudiogramEarSections, mapSpeechSections } from './audgSectionMap'
import { mapComfortLevels } from './audgComfortLevels'
import { mapWeberAndAdditionalMasking } from './audgWeberMasking'
import type { UnrecognizedTokenLog } from './stimulusSignalOutput'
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

function parseStandardCode(raw: unknown): string | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw)
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (/^\d+$/.test(trimmed)) return trimmed
  }
  return undefined
}

export function projectAudgFromHimsa(
  normalized: Record<string, unknown>,
  fallbackEar: EarSideKey,
  onUnrecognized?: (event: UnrecognizedTokenLog) => void,
): AudgDataV1 | null {
  const std = normalized.HIMSAAudiometricStandard
  if (!isRecord(std)) return null
  const version =
    parseStandardCode(std['@Version']) ??
    (typeof std['@Version'] === 'string' && std['@Version'].trim().length > 0
      ? std['@Version'].trim()
      : '500')
  const convertedRaw = parseStandardCode(std['@ConvertedFromDataStandard'])
  const convertedFromDataStandard =
    convertedRaw != null && convertedRaw !== version ? convertedRaw : undefined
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
  const comfort = mapComfortLevels(std, fallbackEar, onUnrecognized)
  const ptaAverages = mapPtaAverages(std)
  const weberMasking = mapWeberAndAdditionalMasking(std, onUnrecognized)

  if (
    ears.length === 0 &&
    speechDiscrimination.length === 0 &&
    speechReception.length === 0 &&
    uncomfortableLevel.length === 0 &&
    weberMasking.weber == null &&
    weberMasking.additionalMasking == null &&
    comfort.mostComfortableLevel == null &&
    comfort.speechMostComfortableLevel == null &&
    comfort.speechUncomfortableLevel == null
  ) {
    return null
  }

  return {
    noahStandardVersion: version,
    ...(convertedFromDataStandard != null ? { convertedFromDataStandard } : {}),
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
    ...comfort,
    ptaAverages,
    ...(weberMasking.weber != null ? { weber: weberMasking.weber } : {}),
    ...(weberMasking.additionalMasking != null
      ? { additionalMasking: weberMasking.additionalMasking }
      : {}),
  }
}
