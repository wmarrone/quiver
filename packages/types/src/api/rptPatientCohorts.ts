import { z } from 'zod'

export type RptPatientCohortMonthStatus = {
  year: number
  /** Calendar month 1–12 (UTC). */
  month: number
  computedAt: string | null
  newPatientCount: number
  repurchaseCount: number
}

export type RptPatientCohortStatusResponse = {
  from: string
  to: string
  months: readonly RptPatientCohortMonthStatus[]
}

export type RptPatientCohortRebuildRangeResponse = {
  from: string
  to: string
  /** First UTC month with hearing-test data, or null when org has none yet. */
  earliestDataMonth: string | null
}

export const recomputeRptPatientCohortsRequestSchema = z
  .object({
    from: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional(),
    to: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional(),
  })
  .strict()

export type RecomputeRptPatientCohortsRequest = z.infer<
  typeof recomputeRptPatientCohortsRequestSchema
>

export type RptPatientCohortStatusQuery = {
  from: string
  to: string
}
