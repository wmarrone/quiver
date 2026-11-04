import { isPracticeOrgTypeCode } from '@quiver/types'

export type OperatingUnitHelpVariant = 'practice' | 'practiceGroup' | 'portfolio'

export function operatingUnitHelpVariant(input: {
  isPracticeGroup?: boolean | null
  orgType?: number | null
}): OperatingUnitHelpVariant {
  if (input.isPracticeGroup === true) return 'practiceGroup'
  if (input.orgType != null && isPracticeOrgTypeCode(input.orgType)) return 'practice'
  return 'portfolio'
}

/** One-sentence list subtitle / empty-state copy. Same story as the help dialog. */
export const OPERATING_UNIT_LIST_SUBTITLE: Record<OperatingUnitHelpVariant, string> = {
  practice:
    'Optional groups of locations within a practice, for example a region or brand. Locations do not need one.',
  practiceGroup: 'Group units span your EHR practices; matching units still live on each practice.',
  portfolio:
    'You are looking across owned practices. Units still belong to a practice — do not create extra Networks for region or brand.',
}
