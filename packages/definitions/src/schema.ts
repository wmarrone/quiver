import type {
  ChannelAxis,
  DefinitionKind,
  DefinitionSourceBinding,
  DefinitionUnit,
  ReviewStatus,
  SourceChannel,
  SourceOrigin,
} from '@quiver/types'

/** Amended R22. The wire unions live in `@quiver/types` so the route and the tools share them. */
export type {
  ChannelAxis,
  DefinitionKind,
  DefinitionSourceBinding,
  DefinitionUnit,
  ReviewStatus,
  SourceChannel,
  SourceOrigin,
}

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
  sources: readonly DefinitionSourceBinding[]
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
  'sources',
] as const satisfies readonly (keyof DefinitionEntry)[]

type EntryInput = Omit<DefinitionEntry, 'version' | 'owner' | 'effectiveDate' | 'sources'> & {
  sources?: readonly DefinitionSourceBinding[]
}

export function entry<const T extends EntryInput>(input: T) {
  return {
    ...input,
    sources: input.sources ?? ([] as readonly DefinitionSourceBinding[]),
    version: 1 as const,
    owner: DEFINITION_OWNER,
    effectiveDate: DEFINITION_EFFECTIVE_DATE,
  }
}
