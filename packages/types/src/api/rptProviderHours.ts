import { z } from 'zod'

export type RptLocationMonthlyHoursSource = 'computed' | 'manual'

export type RptLocationMonthlyHoursSnapshot = {
  periodStart: string
  periodEnd: string
  hours: number
}

export type RptProviderSummary = {
  id: number
  slug: string
  fullName: string | null
  givenName: string | null
  familyName: string | null
}

export type RptProviderLocationAssignmentResponse = {
  slug: string
  orgId: number
  locationId: number
  locationSlug: string
  locationName: string
  cdrEhrUserId: number
  providerSlug: string
  providerName: string | null
  weeklyHours: number
  effectiveStart: string
  effectiveEnd: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type RptLocationMonthlyHoursCell = {
  locationId: number
  locationSlug: string
  locationName: string
  year: number
  month: number
  hours: number
  source: RptLocationMonthlyHoursSource
  updatedAt: string
}

export type RptLocationOpeningContext = {
  locationSlug: string
  locationName: string
  openedOn: string | null
  effectiveOpenedOn: string | null
}

export type RptLocationMonthlyHoursGridResponse = {
  from: string
  to: string
  locationOpeningContext: readonly RptLocationOpeningContext[]
  cells: readonly RptLocationMonthlyHoursCell[]
}

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const createRptProviderAssignmentRequestSchema = z
  .object({
    locationSlug: z.string().min(1),
    providerSlug: z.string().min(1),
    weeklyHours: z.number().positive().max(168),
    effectiveStart: isoDateSchema,
    effectiveEnd: isoDateSchema.nullable().optional(),
  })
  .strict()

export type CreateRptProviderAssignmentRequest = z.infer<
  typeof createRptProviderAssignmentRequestSchema
>

export const patchRptProviderAssignmentRequestSchema = z
  .object({
    weeklyHours: z.number().positive().max(168).optional(),
    effectiveStart: isoDateSchema.optional(),
    effectiveEnd: isoDateSchema.nullable().optional(),
  })
  .strict()

export type PatchRptProviderAssignmentRequest = z.infer<
  typeof patchRptProviderAssignmentRequestSchema
>

export const putRptLocationMonthlyHoursRequestSchema = z
  .object({
    hours: z.number().min(0).max(999999),
  })
  .strict()

export type PutRptLocationMonthlyHoursRequest = z.infer<
  typeof putRptLocationMonthlyHoursRequestSchema
>

export const recomputeRptLocationMonthlyHoursRequestSchema = z
  .object({
    locationSlug: z.string().min(1).optional(),
    from: z.string().regex(/^\d{4}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}$/),
  })
  .strict()

export type RecomputeRptLocationMonthlyHoursRequest = z.infer<
  typeof recomputeRptLocationMonthlyHoursRequestSchema
>
