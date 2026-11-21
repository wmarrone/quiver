import { z } from 'zod'
import type { FeatureKey } from '../featureCatalog.js'
import {
  kpiDirectionSchema,
  kpiHistoryClassSchema,
  kpiHistoryDomainSchema,
  kpiPoolingKindSchema,
} from './kpiHistory.js'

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

export const kpiDefinitionMetaSchema = z
  .object({
    domain: kpiHistoryDomainSchema,
    kpiClass: kpiHistoryClassSchema,
    direction: kpiDirectionSchema,
    lowerIsBetter: z.boolean(),
    poolingKind: kpiPoolingKindSchema,
    poolingNotes: z.string(),
    historySource: z.enum(['monthly-snapshot', 'live-as-of']),
    alignmentNotice: z.string().nullable(),
  })
  .strict()

export const definitionListItemSchema = z
  .object({
    id: z.string(),
    kind: z.enum(DEFINITION_KINDS),
    version: z.number(),
    label: z.string(),
    unit: z.enum(DEFINITION_UNITS),
    axis: z.enum(CHANNEL_AXES),
    plainLanguage: z.string(),
    inputs: z.array(z.string()),
    fields: z.array(z.string()),
    bucketDate: z.string(),
    completionClock: z.string(),
    grain: z.string(),
    effectiveDate: z.string(),
    reviewStatus: z.enum(REVIEW_STATUSES),
    surfaces: z.array(z.enum(DEFINITION_SURFACES)),
    helpTitle: z.string().nullable().optional(),
    helpText: z.string().nullable().optional(),
    kpi: kpiDefinitionMetaSchema.optional(),
  })
  .strict()

export const definitionsListResponseSchema = z
  .object({
    definitionVersion: z.number(),
    items: z.array(definitionListItemSchema),
  })
  .strict()

export type KpiDefinitionMeta = z.infer<typeof kpiDefinitionMetaSchema>
export type DefinitionListItem = z.infer<typeof definitionListItemSchema>
export type DefinitionsListResponse = z.infer<typeof definitionsListResponseSchema>
