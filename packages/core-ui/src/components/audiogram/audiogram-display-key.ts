import {
  isAidedHearingInstrumentCondition,
  isNoResponseStatus,
  isToneThreshold,
  type AudgDataV1,
  type AudgEarV1,
} from '@quiver/types'

import {
  AUDIOGRAM_SYMBOL_META,
  resolvePointSymbol,
  type AudiogramSymbolCategory,
  type AudiogramSymbolKind,
} from './audg-data.js'
import {
  audgHasRetainedComfortSpeechOrWeber,
  isDisplayableSpeechSection,
} from './audiogram-retained-measures.js'

export { audgHasRetainedComfortSpeechOrWeber }

export const AUDIOGRAM_DISPLAY_KEY_IDS = [
  'acThresholds',
  'bcThresholds',
  'soundField',
  'binaural',
  'masking',
  'noResponse',
  'statusMarkers',
  'toneUcl',
  'toneMcl',
  'srt',
  'speechDiscrimination',
  'speechMcl',
  'speechUcl',
  'weber',
] as const

export const AUDIOGRAM_CHART_DISPLAY_KEY_IDS = [
  'acThresholds',
  'bcThresholds',
  'soundField',
  'binaural',
  'masking',
  'noResponse',
  'statusMarkers',
  'toneUcl',
  'toneMcl',
] as const

export type AudiogramDisplayKeyId = (typeof AUDIOGRAM_DISPLAY_KEY_IDS)[number]

export type AudiogramDisplayKey = Record<AudiogramDisplayKeyId, boolean>

/** Fixed legend labels. They are not read from the audiogram payload. */
export const AUDIOGRAM_DISPLAY_LEGEND_LABELS: Record<AudiogramDisplayKeyId, string> = {
  acThresholds: 'AC thresholds',
  bcThresholds: 'BC thresholds',
  soundField: 'Sound field',
  binaural: 'Binaural',
  masking: 'Masking',
  noResponse: 'No response',
  statusMarkers: 'Status markers',
  toneUcl: 'Tone UCL',
  toneMcl: 'Tone MCL',
  srt: 'SRT',
  speechDiscrimination: 'Speech discrimination',
  speechMcl: 'Speech MCL',
  speechUcl: 'Speech UCL',
  weber: 'Weber',
}

export const ALL_ON_AUDIOGRAM_DISPLAY_KEY = {
  acThresholds: true,
  bcThresholds: true,
  soundField: true,
  binaural: true,
  masking: true,
  noResponse: true,
  statusMarkers: true,
  toneUcl: true,
  toneMcl: true,
  srt: true,
  speechDiscrimination: true,
  speechMcl: true,
  speechUcl: true,
  weber: true,
} satisfies AudiogramDisplayKey

export type AudiogramDisplayPresence = Record<AudiogramDisplayKeyId, boolean>

function toneSections(audg: AudgDataV1): AudgEarV1[] {
  return [...audg.ears, ...(audg.uncomfortableLevel ?? []), ...(audg.mostComfortableLevel ?? [])]
}

function speechHasPoint(sections: AudgDataV1['speechReception'] | undefined): boolean {
  return (sections ?? []).some(isDisplayableSpeechSection)
}

function toneHasPoint(sections: AudgDataV1['uncomfortableLevel'] | undefined): boolean {
  return (sections ?? []).some((section) => section.tonePoints.length > 0)
}

function pointCategory(ear: AudgEarV1, masked: boolean): AudiogramSymbolCategory {
  const kind: AudiogramSymbolKind = resolvePointSymbol({
    earSide: ear.earSide,
    stimulusOutput: ear.stimulusOutput,
    masked,
    aided: isAidedHearingInstrumentCondition(ear.hearingInstrumentCondition),
  })
  return AUDIOGRAM_SYMBOL_META[kind].category
}

/**
 * Checks if any tone threshold point (or Format 502 additional masked point when maskedFilter !== false)
 * belongs to `category`. When `maskedFilter` is omitted, matches both masked and unmasked points.
 */
function earHasCategory(
  audg: AudgDataV1,
  category: AudiogramSymbolCategory,
  maskedFilter?: boolean,
): boolean {
  for (const ear of audg.ears) {
    for (const point of ear.tonePoints) {
      if (
        isToneThreshold(point.status) &&
        (maskedFilter == null || point.masked === maskedFilter) &&
        pointCategory(ear, point.masked) === category
      ) {
        return true
      }
      const amp = point.additionalMaskingPoint
      if (
        maskedFilter === true &&
        amp != null &&
        isToneThreshold(amp.status) &&
        pointCategory(ear, true) === category
      ) {
        return true
      }
    }
  }
  return false
}

function hasMasking(audg: AudgDataV1): boolean {
  if ((audg.additionalMasking?.length ?? 0) > 0) return true
  for (const ear of toneSections(audg)) {
    for (const point of ear.tonePoints) {
      if (point.masked || point.additionalMaskingPoint != null) return true
      if (point.maskingLevelDb != null && Number.isFinite(point.maskingLevelDb)) return true
    }
  }
  return false
}

function hasNoResponse(audg: AudgDataV1): boolean {
  for (const ear of toneSections(audg)) {
    for (const point of ear.tonePoints) {
      if (isToneThreshold(point.status) && isNoResponseStatus(point.status)) return true
      const amp = point.additionalMaskingPoint
      if (amp != null && isToneThreshold(amp.status) && isNoResponseStatus(amp.status)) return true
    }
  }
  return false
}

function hasStatusMarker(audg: AudgDataV1): boolean {
  for (const ear of toneSections(audg)) {
    if (
      ear.tonePoints.some(
        (point) =>
          !isToneThreshold(point.status) ||
          (point.additionalMaskingPoint != null &&
            !isToneThreshold(point.additionalMaskingPoint.status)),
      )
    ) {
      return true
    }
  }
  return false
}

export function presentAudiogramEntries(audg: AudgDataV1): AudiogramDisplayPresence {
  return {
    acThresholds: earHasCategory(audg, 'ac'),
    bcThresholds: earHasCategory(audg, 'bc'),
    soundField: earHasCategory(audg, 'sf'),
    binaural: earHasCategory(audg, 'binaural'),
    masking: hasMasking(audg),
    noResponse: hasNoResponse(audg),
    statusMarkers: hasStatusMarker(audg),
    toneUcl: toneHasPoint(audg.uncomfortableLevel),
    toneMcl: toneHasPoint(audg.mostComfortableLevel),
    srt: speechHasPoint(audg.speechReception),
    speechDiscrimination: speechHasPoint(audg.speechDiscrimination),
    speechMcl: speechHasPoint(audg.speechMostComfortableLevel),
    speechUcl: speechHasPoint(audg.speechUncomfortableLevel),
    weber: (audg.weber?.points.length ?? 0) > 0,
  }
}

/** Ears passed to the threshold series for legacy stacked display key (QVR-68). */
export function thresholdEarsForDisplay(audg: AudgDataV1, key: AudiogramDisplayKey): AudgDataV1 {
  const filter = chartFilterFromDisplayKey(key)
  const stripPrimaryMasking = !key.masking
  return {
    ...audg,
    ears: audg.ears.map((ear) => ({
      ...ear,
      tonePoints: ear.tonePoints.flatMap((point) => {
        const kept = filterTonePoint(ear, point, filter, stripPrimaryMasking)
        return kept == null ? [] : [kept]
      }),
    })),
  }
}

export const AUDIOGRAM_CHART_EAR_FILTER_IDS = ['rightEar', 'leftEar'] as const

export const AUDIOGRAM_CHART_CURVE_FILTER_IDS = [
  'acUnmasked',
  'acMasked',
  'bcUnmasked',
  'bcMasked',
  'sfUnmasked',
  'sfMasked',
  'binauralUnmasked',
  'binauralMasked',
  'noResponse',
  'statusMarkers',
  'toneUcl',
  'toneMcl',
] as const

export const AUDIOGRAM_CHART_FILTER_IDS = [
  ...AUDIOGRAM_CHART_EAR_FILTER_IDS,
  ...AUDIOGRAM_CHART_CURVE_FILTER_IDS,
] as const

export type AudiogramEarView = 'both' | 'right' | 'left'

export type AudiogramChartFilterId = (typeof AUDIOGRAM_CHART_FILTER_IDS)[number]
export type AudiogramChartFilter = Record<AudiogramChartFilterId, boolean>
export type AudiogramChartFilterPresence = Record<AudiogramChartFilterId, boolean>

export const AUDIOGRAM_CHART_FILTER_LABELS: Record<AudiogramChartFilterId, string> = {
  rightEar: 'Right',
  leftEar: 'Left',
  acUnmasked: 'AC unmasked',
  acMasked: 'AC masked',
  bcUnmasked: 'BC unmasked',
  bcMasked: 'BC masked',
  sfUnmasked: 'Sound field',
  sfMasked: 'Sound field masked',
  binauralUnmasked: 'Binaural',
  binauralMasked: 'Binaural masked',
  noResponse: 'No response',
  statusMarkers: 'Status markers',
  toneUcl: 'Tone UCL',
  toneMcl: 'Tone MCL',
}

export function chartFilterFromDisplayKey(preset: AudiogramDisplayKey): AudiogramChartFilter {
  return {
    rightEar: true,
    leftEar: true,
    acUnmasked: preset.acThresholds,
    acMasked: preset.acThresholds && preset.masking,
    bcUnmasked: preset.bcThresholds,
    bcMasked: preset.bcThresholds && preset.masking,
    sfUnmasked: preset.soundField,
    sfMasked: preset.soundField && preset.masking,
    binauralUnmasked: preset.binaural,
    binauralMasked: preset.binaural && preset.masking,
    noResponse: preset.noResponse,
    statusMarkers: preset.statusMarkers,
    toneUcl: preset.toneUcl,
    toneMcl: preset.toneMcl,
  }
}

export function comfortDisplayKeyFromChartFilter(
  filter: AudiogramChartFilter,
): AudiogramDisplayKey {
  return {
    ...ALL_ON_AUDIOGRAM_DISPLAY_KEY,
    noResponse: filter.noResponse,
    statusMarkers: filter.statusMarkers,
    toneUcl: filter.toneUcl,
    toneMcl: filter.toneMcl,
  }
}

function hasEarSideInToneSections(audg: AudgDataV1, earSide: 'left' | 'right'): boolean {
  return toneSections(audg).some(
    (section) => section.earSide === earSide && section.tonePoints.length > 0,
  )
}

export function presentAudiogramChartFilters(audg: AudgDataV1): AudiogramChartFilterPresence {
  return {
    rightEar: hasEarSideInToneSections(audg, 'right'),
    leftEar: hasEarSideInToneSections(audg, 'left'),
    acUnmasked: earHasCategory(audg, 'ac', false),
    acMasked: earHasCategory(audg, 'ac', true),
    bcUnmasked: earHasCategory(audg, 'bc', false),
    bcMasked: earHasCategory(audg, 'bc', true),
    sfUnmasked: earHasCategory(audg, 'sf', false),
    sfMasked: earHasCategory(audg, 'sf', true),
    binauralUnmasked: earHasCategory(audg, 'binaural', false),
    binauralMasked: earHasCategory(audg, 'binaural', true),
    noResponse: hasNoResponse(audg),
    statusMarkers: hasStatusMarker(audg),
    toneUcl: toneHasPoint(audg.uncomfortableLevel),
    toneMcl: toneHasPoint(audg.mostComfortableLevel),
  }
}

function earSideAllowed(earSide: AudgEarV1['earSide'], filter: AudiogramChartFilter): boolean {
  if (earSide === 'right') return filter.rightEar
  if (earSide === 'left') return filter.leftEar
  return true
}

function categoryAllowed(
  category: AudiogramSymbolCategory,
  masked: boolean,
  filter: AudiogramChartFilter,
): boolean {
  if (category === 'binaural') return masked ? filter.binauralMasked : filter.binauralUnmasked
  if (category === 'sf') return masked ? filter.sfMasked : filter.sfUnmasked
  if (category === 'bc') return masked ? filter.bcMasked : filter.bcUnmasked
  if (category === 'ac') return masked ? filter.acMasked : filter.acUnmasked
  return true
}

function filterTonePoint(
  ear: AudgEarV1,
  point: AudgEarV1['tonePoints'][number],
  filter: AudiogramChartFilter,
  stripPrimaryMasking: boolean,
): AudgEarV1['tonePoints'][number] | null {
  const amp = point.additionalMaskingPoint
  const ampVisible =
    amp != null &&
    (!isToneThreshold(amp.status)
      ? filter.statusMarkers
      : (!isNoResponseStatus(amp.status) || filter.noResponse) &&
        categoryAllowed(pointCategory(ear, true), true, filter))

  const effectivePrimaryMasked = stripPrimaryMasking ? false : point.masked
  const primaryVisible = !isToneThreshold(point.status)
    ? filter.statusMarkers
    : (!isNoResponseStatus(point.status) || filter.noResponse) &&
      categoryAllowed(pointCategory(ear, effectivePrimaryMasked), effectivePrimaryMasked, filter)

  if (primaryVisible) {
    const nextAmp = ampVisible ? amp : undefined
    if (effectivePrimaryMasked === point.masked && nextAmp === point.additionalMaskingPoint) {
      return point
    }
    return { ...point, masked: effectivePrimaryMasked, additionalMaskingPoint: nextAmp }
  }
  if (!stripPrimaryMasking && ampVisible && amp != null) {
    return {
      frequencyHz: point.frequencyHz,
      levelDb: amp.levelDb,
      ...(point.levelUnit != null ? { levelUnit: point.levelUnit } : {}),
      status: amp.status,
      masked: true,
      ...(amp.maskingLevelDb != null ? { maskingLevelDb: amp.maskingLevelDb } : {}),
    }
  }
  return null
}

/** Filters threshold and comfort tone sections for the interactive chart Key Panel without altering tables. */
export function filterAudgForChart(audg: AudgDataV1, filter: AudiogramChartFilter): AudgDataV1 {
  return {
    ...audg,
    ears: audg.ears
      .filter((ear) => earSideAllowed(ear.earSide, filter))
      .map((ear) => ({
        ...ear,
        tonePoints: ear.tonePoints.flatMap((point) => {
          const kept = filterTonePoint(ear, point, filter, false)
          return kept == null ? [] : [kept]
        }),
      })),
    ...(audg.uncomfortableLevel != null
      ? {
          uncomfortableLevel: audg.uncomfortableLevel.filter((ear) =>
            earSideAllowed(ear.earSide, filter),
          ),
        }
      : {}),
    ...(audg.mostComfortableLevel != null
      ? {
          mostComfortableLevel: audg.mostComfortableLevel.filter((ear) =>
            earSideAllowed(ear.earSide, filter),
          ),
        }
      : {}),
  }
}
