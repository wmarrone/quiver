import type { FeatureKey } from '../featureCatalog.js'

export const DEFINITION_KINDS = ['kpi', 'datapoint', 'rule'] as const
export type DefinitionKind = (typeof DEFINITION_KINDS)[number]

export const DEFINITION_UNITS = [
  'percent',
  'cents',
  'dollars',
  'count',
  'hours',
  'minutes',
  'days',
  'none',
] as const
export type DefinitionUnit = (typeof DEFINITION_UNITS)[number]

export const CHANNEL_AXES = ['booked', 'billed', 'none'] as const
export type ChannelAxis = (typeof CHANNEL_AXES)[number]

export const REVIEW_STATUSES = ['as-built', 'provisional-pending-sme', 'sme-approved'] as const
export type ReviewStatus = (typeof REVIEW_STATUSES)[number]

export const DEFINITION_SURFACES = ['vcp', 'financial'] as const
export type DefinitionSurface = (typeof DEFINITION_SURFACES)[number]

/** Features that may read the definition registry. The route, the screen, and the nav share this list. */
export const DEFINITIONS_FEATURE_KEYS = [
  'vcp.calculator',
  'vcp.planner',
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
] as const satisfies readonly FeatureKey[]

export type DefinitionListItem = {
  id: string
  kind: DefinitionKind
  version: number
  label: string
  unit: DefinitionUnit
  axis: ChannelAxis
  plainLanguage: string
  inputs: string[]
  fields: string[]
  bucketDate: string
  completionClock: string
  grain: string
  effectiveDate: string
  reviewStatus: ReviewStatus
  surfaces: DefinitionSurface[]
}

export type DefinitionsListResponse = {
  definitionVersion: number
  items: DefinitionListItem[]
}
