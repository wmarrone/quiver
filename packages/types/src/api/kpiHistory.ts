import { z } from 'zod'

export const kpiHistoryScopeKind = z.enum([
  'location',
  'operatingUnit',
  'practice',
  'practiceGroup',
  'organization',
  'unattributed',
  'grantedLocations',
])

export const kpiHistoryQuery = z.strictObject({
  months: z.coerce.number().int().min(1).max(240).optional(),
  endMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  includeCurrentMonth: z.enum(['true', 'false']).optional(),
  /** Comma-separated tree node ids. Omitted means the tree's default selection. */
  nodes: z.string().min(1).max(4000).optional(),
  includeBreakdown: z.enum(['true', 'false']).optional(),
  kpiId: z.string().min(1).optional(),
})

export type KpiHistoryQuery = z.infer<typeof kpiHistoryQuery>

export const kpiNullReason = z.enum([
  'mixed_versions_pending_recompute',
  'live_queue_closed_month',
  'no_data',
  'concession_mapping_recompute_pending',
])

export const kpiCell = z.union([
  z.strictObject({ value: z.number() }),
  z.strictObject({ value: z.null(), nullReason: kpiNullReason }),
])

const yoyKind = z.enum(['percentagePoints', 'relativeChange'])

export const kpiYoy = z.union([
  z.strictObject({ kind: yoyKind, value: z.number() }),
  z.strictObject({ kind: yoyKind, value: z.null(), nullReason: kpiNullReason }),
])

export const kpiNote = z.enum(['sum_of_locations', 'sum_of_practices'])

export const kpiHistoryScope = z.strictObject({
  kind: kpiHistoryScopeKind,
  /** Tree node id. A pooled selection joins the chosen ids with commas. */
  nodeId: z.string().min(1),
  slug: z.string().nullable(),
  label: z.string(),
  earliestMonth: z.string().nullable(),
  values: z.record(z.string(), z.array(kpiCell)),
  yoy: z.record(z.string(), kpiYoy),
  notes: z.record(z.string(), kpiNote).optional(),
  includedPracticeCount: z.number().int().optional(),
})

const adjustmentBucketAmounts = z.strictObject({
  price_concession: z.number(),
  write_off: z.number(),
  negotiated_rate: z.number(),
  other: z.number(),
})

export const adjustmentBreakdownCell = z.union([
  adjustmentBucketAmounts,
  z.strictObject({
    value: z.null(),
    nullReason: z.enum(['concession_mapping_recompute_pending', 'no_data']),
  }),
])

export const kpiHistoryAdjustments = z.strictObject({
  otherTypeCount: z.number().int(),
  /** Price-concession datapoint, pending with the buckets. */
  priceConcession: z.array(adjustmentBreakdownCell),
  revenue: z.array(adjustmentBreakdownCell),
  atp: z.array(adjustmentBreakdownCell),
  privateAtp: z.array(adjustmentBreakdownCell),
  tpaFit: z.array(adjustmentBreakdownCell),
  tpaAddl: z.array(adjustmentBreakdownCell),
})

export const kpiHistoryResponse = z.strictObject({
  months: z.array(z.string()),
  scope: kpiHistoryScope,
  breakdown: z.array(kpiHistoryScope).optional(),
  adjustments: kpiHistoryAdjustments.optional(),
  currentMonthComputedAt: z.string().nullable().optional(),
})

export type KpiHistoryResponse = z.infer<typeof kpiHistoryResponse>
export type KpiHistoryScope = z.infer<typeof kpiHistoryScope>
export type KpiCell = z.infer<typeof kpiCell>
export type KpiNote = z.infer<typeof kpiNote>
export type KpiNullReason = z.infer<typeof kpiNullReason>

export const kpiHistoryTreeKind = z.enum([
  'root',
  'network',
  'practice',
  'operating_unit',
  'location',
  'unattributed',
  'granted_locations',
])

export const kpiHistoryTreeNode = z.strictObject({
  id: z.string().min(1),
  kind: kpiHistoryTreeKind,
  name: z.string(),
  slug: z.string().nullable(),
  parentId: z.string().nullable(),
  inactive: z.boolean(),
})

export const kpiHistoryTreeResponse = z.strictObject({
  nodes: z.array(kpiHistoryTreeNode),
  defaultSelection: z.array(z.string()),
})

export type KpiHistoryTreeResponse = z.infer<typeof kpiHistoryTreeResponse>
export type KpiHistoryTreeNode = z.infer<typeof kpiHistoryTreeNode>
export type KpiHistoryTreeKind = z.infer<typeof kpiHistoryTreeKind>
