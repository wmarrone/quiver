/** Amended R22. `reviewStatus` uses the build-plan spellings. */
export type DefinitionKind = 'kpi' | 'datapoint' | 'rule'
export type DefinitionUnit =
  | 'percent'
  | 'cents'
  | 'dollars'
  | 'count'
  | 'hours'
  | 'minutes'
  | 'days'
  | 'none'
export type ChannelAxis = 'booked' | 'billed' | 'none'
export type ReviewStatus = 'as-built' | 'provisional-pending-sme' | 'sme-approved'

export const DEFINITION_OWNER = '@mark-arrowaud' as const
export const DEFINITION_EFFECTIVE_DATE = '2026-10-21'

export type DefinitionEntry = {
  id: string
  kind: DefinitionKind
  version: number
  label: string
  unit: DefinitionUnit
  axis: ChannelAxis
  plainLanguage: string
  inputs: readonly string[]
  fields: readonly string[]
  dependents: readonly string[]
  bucketDate: string
  completionClock: string
  grain: string
  owner: typeof DEFINITION_OWNER
  effectiveDate: string
  reviewStatus: ReviewStatus
}

export const DEFINITION_ENTRY_KEYS = [
  'id',
  'kind',
  'version',
  'label',
  'unit',
  'axis',
  'plainLanguage',
  'inputs',
  'fields',
  'dependents',
  'bucketDate',
  'completionClock',
  'grain',
  'owner',
  'effectiveDate',
  'reviewStatus',
] as const satisfies readonly (keyof DefinitionEntry)[]

type EntryInput = Omit<DefinitionEntry, 'version' | 'owner' | 'effectiveDate'>

export function entry<const T extends EntryInput>(input: T) {
  return {
    ...input,
    version: 1 as const,
    owner: DEFINITION_OWNER,
    effectiveDate: DEFINITION_EFFECTIVE_DATE,
  }
}
