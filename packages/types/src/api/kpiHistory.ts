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
  scopeKind: kpiHistoryScopeKind.optional(),
  scopeSlug: z.string().min(1).optional(),
  includeBreakdown: z.enum(['true', 'false']).optional(),
  kpiId: z.string().min(1).optional(),
})

export type KpiHistoryQuery = z.infer<typeof kpiHistoryQuery>

export const kpiNullReason = z.enum([
  'mixed_versions_pending_recompute',
  'live_queue_closed_month',
  'no_data',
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
  slug: z.string().nullable(),
  label: z.string(),
  earliestMonth: z.string().nullable(),
  values: z.record(z.string(), z.array(kpiCell)),
  yoy: z.record(z.string(), kpiYoy),
  notes: z.record(z.string(), kpiNote).optional(),
})

export const kpiHistoryResponse = z.strictObject({
  months: z.array(z.string()),
  scope: kpiHistoryScope.extend({
    includedPracticeCount: z.number().int().optional(),
  }),
  breakdown: z.array(kpiHistoryScope).optional(),
  currentMonthComputedAt: z.string().nullable().optional(),
})

export type KpiHistoryResponse = z.infer<typeof kpiHistoryResponse>
export type KpiHistoryScope = z.infer<typeof kpiHistoryScope>
export type KpiCell = z.infer<typeof kpiCell>
export type KpiNote = z.infer<typeof kpiNote>
export type KpiNullReason = z.infer<typeof kpiNullReason>

export const kpiHistoryScopeOption = z.strictObject({
  kind: kpiHistoryScopeKind,
  slug: z.string().nullable(),
  label: z.string(),
  inactive: z.boolean(),
})

export const kpiHistoryScopesResponse = z.strictObject({
  scopes: z.array(kpiHistoryScopeOption),
  defaultScope: z
    .strictObject({
      kind: kpiHistoryScopeKind,
      slug: z.string().nullable(),
    })
    .nullable(),
})

export type KpiHistoryScopesResponse = z.infer<typeof kpiHistoryScopesResponse>
export type KpiHistoryScopeOption = z.infer<typeof kpiHistoryScopeOption>
