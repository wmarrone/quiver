import { isNoResponseStatus, isToneThreshold, type AudgDataV1, type AudgEarV1 } from '@quiver/types'

import { resolvePointSymbol, type AudiogramSymbolKind } from './audg-data.js'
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

function pointKind(ear: AudgEarV1, point: AudgEarV1['tonePoints'][number]): AudiogramSymbolKind {
  return resolvePointSymbol({
    earSide: ear.earSide,
    stimulusOutput: ear.stimulusOutput,
    masked: point.masked,
  })
}

function earHasKind(audg: AudgDataV1, match: (kind: AudiogramSymbolKind) => boolean): boolean {
  for (const ear of audg.ears) {
    for (const point of ear.tonePoints) {
      if (!isToneThreshold(point.status)) continue
      if (match(pointKind(ear, point))) return true
    }
  }
  return false
}

function isAcKind(kind: AudiogramSymbolKind): boolean {
  return kind.startsWith('ac_')
}

function isBcKind(kind: AudiogramSymbolKind): boolean {
  return kind.startsWith('bc_')
}

function hasMasking(audg: AudgDataV1): boolean {
  if ((audg.additionalMasking?.length ?? 0) > 0) return true
  for (const ear of toneSections(audg)) {
    for (const point of ear.tonePoints) {
      if (point.masked) return true
      if (point.maskingLevelDb != null && Number.isFinite(point.maskingLevelDb)) return true
    }
  }
  return false
}

function hasNoResponse(audg: AudgDataV1): boolean {
  for (const ear of toneSections(audg)) {
    for (const point of ear.tonePoints) {
      if (isToneThreshold(point.status) && isNoResponseStatus(point.status)) return true
    }
  }
  return false
}

function hasStatusMarker(audg: AudgDataV1): boolean {
  for (const ear of toneSections(audg)) {
    if (ear.tonePoints.some((point) => !isToneThreshold(point.status))) return true
  }
  return false
}

export function presentAudiogramEntries(audg: AudgDataV1): AudiogramDisplayPresence {
  return {
    acThresholds: earHasKind(audg, isAcKind),
    bcThresholds: earHasKind(audg, isBcKind),
    soundField: earHasKind(audg, (kind) => kind === 'sf'),
    binaural: earHasKind(audg, (kind) => kind === 'binaural'),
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

function primaryOn(kind: AudiogramSymbolKind, key: AudiogramDisplayKey): boolean {
  if (kind === 'binaural') return key.binaural
  if (kind === 'sf') return key.soundField
  if (isBcKind(kind)) return key.bcThresholds
  if (isAcKind(kind)) return key.acThresholds
  return true
}

function keptTonePoint(
  ear: AudgEarV1,
  point: AudgEarV1['tonePoints'][number],
  key: AudiogramDisplayKey,
): AudgEarV1['tonePoints'][number] | null {
  if (!isToneThreshold(point.status)) return key.statusMarkers ? point : null
  if (isNoResponseStatus(point.status) && !key.noResponse) return null
  if (!primaryOn(pointKind(ear, point), key)) return null
  if (!key.masking && point.masked) return { ...point, masked: false }
  return point
}

/** Ears passed to the threshold series. Comfort and speech stay on the original record. */
export function thresholdEarsForDisplay(audg: AudgDataV1, key: AudiogramDisplayKey): AudgDataV1 {
  return {
    ...audg,
    ears: audg.ears.map((ear) => ({
      ...ear,
      tonePoints: ear.tonePoints.flatMap((point) => {
        const kept = keptTonePoint(ear, point, key)
        return kept == null ? [] : [kept]
      }),
    })),
  }
}
