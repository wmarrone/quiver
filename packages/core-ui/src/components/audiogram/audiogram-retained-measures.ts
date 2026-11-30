import type { AudgDataV1 } from '@quiver/types'

type SpeechSection = NonNullable<AudgDataV1['speechDiscrimination']>[number]

const UNSUPPORTED_SPEECH_SIGNAL_OUTPUT = /^(unknown|nosignaloutput)$/i

/**
 * True when a speech section carries at least one point and is not an unsupported
 * placeholder slot (Unknown / NoSignalOutput / OTHER).
 */
export function isDisplayableSpeechSection(section: SpeechSection): boolean {
  if (section.points.length === 0) return false
  if (section.stimulusOutput === 'OTHER') return false
  const rawOutput =
    section.conditions?.StimulusSignalOutput ?? section.conditions?.stimulusSignalOutput
  return !(typeof rawOutput === 'string' && UNSUPPORTED_SPEECH_SIGNAL_OUTPUT.test(rawOutput.trim()))
}

function toneSectionHasPoint(sections: AudgDataV1['uncomfortableLevel'] | undefined): boolean {
  return (sections ?? []).some((section) => section.tonePoints.length > 0)
}

function speechSectionHasPoint(sections: AudgDataV1['speechDiscrimination'] | undefined): boolean {
  return (sections ?? []).some(isDisplayableSpeechSection)
}

/**
 * True when a comfort, speech, or Weber collection still has a point.
 * SPL-only ears do not count. The display key re-exports this predicate.
 */
export function audgHasRetainedComfortSpeechOrWeber(audg: AudgDataV1): boolean {
  if (toneSectionHasPoint(audg.uncomfortableLevel)) return true
  if (toneSectionHasPoint(audg.mostComfortableLevel)) return true
  if (speechSectionHasPoint(audg.speechDiscrimination)) return true
  if (speechSectionHasPoint(audg.speechReception)) return true
  if (speechSectionHasPoint(audg.speechMostComfortableLevel)) return true
  if (speechSectionHasPoint(audg.speechUncomfortableLevel)) return true
  return (audg.weber?.points.length ?? 0) > 0
}
