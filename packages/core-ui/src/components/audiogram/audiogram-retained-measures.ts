import type { AudgDataV1 } from '@quiver/types'

function toneSectionHasPoint(sections: AudgDataV1['uncomfortableLevel'] | undefined): boolean {
  return (sections ?? []).some((section) => section.tonePoints.length > 0)
}

function speechSectionHasPoint(sections: AudgDataV1['speechDiscrimination'] | undefined): boolean {
  return (sections ?? []).some((section) => section.points.length > 0)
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
