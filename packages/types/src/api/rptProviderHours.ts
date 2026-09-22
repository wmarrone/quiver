import { z } from 'zod'
import { isQuiverAppointmentTypeKey, type QuiverAppointmentTypeKey } from '../quiverAppointmentTypes.js'
import { isOperatingScheduleKey, type OperatingScheduleKey } from '../operatingSchedules.js'
import type { LocationHoursEntry } from './locations.js'
import { locationHoursEntrySchema } from '../schemas/locations.js'
import { isUsTimeZoneId, type UsTimeZoneId } from '../timeZones.js'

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

function refineEffectiveRange(
  value: { effectiveStart?: string; effectiveEnd?: string | null },
  ctx: z.RefinementCtx,
): void {
  if (value.effectiveStart != null && value.effectiveEnd != null && value.effectiveEnd < value.effectiveStart) {
    ctx.addIssue({
      code: 'custom',
      message: 'effectiveEnd must be on or after effectiveStart',
      path: ['effectiveEnd'],
    })
  }
}

export const createRptProviderAssignmentRequestSchema = z
  .object({
    locationSlug: z.string().min(1),
    providerSlug: z.string().min(1),
    weeklyHours: z.number().positive().max(168),
    effectiveStart: isoDateSchema,
    effectiveEnd: isoDateSchema.nullable().optional(),
  })
  .strict()
  .superRefine(refineEffectiveRange)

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
  .superRefine(refineEffectiveRange)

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

export const RPT_SUGGESTION_LOOKBACK_WEEKS = 12
export const RPT_SUGGESTION_WEEKDAY_WEEK_FLOOR = 4
export const RPT_SUGGESTION_PROVIDER_WEEK_FLOOR = 4
export const RPT_SUGGESTION_PAIR_HOUR_FLOOR = 2
export const RPT_SUGGESTION_WEEKLY_HOURS_STEP = 0.5
export const RPT_SUGGESTION_FULL_TIME_WEEKDAY_COUNT = 5
export const RPT_SUGGESTION_VISIT_ROW_CAP = 25_000

export const RPT_SUGGESTION_ELIGIBLE_STATUSES = [
  'unconfirmed',
  'confirmed',
  'arrived',
  'ready',
  'completed',
  'no_show',
] as const

export type RptSuggestionEligibleStatus = (typeof RPT_SUGGESTION_ELIGIBLE_STATUSES)[number]

export type RptSuggestionSetupAction = 'skip' | 'replace'

export type RptSuggestionClockSource = 'csv' | 'api'

export type RptSuggestionTimeZoneSource = 'stored' | 'fallback' | 'override'

export type RptSuggestionWeekdayWindow = {
  dayOfWeek: number
  opensAt: string | null
  closesAt: string | null
  weeksObserved: number
}

export type RptSuggestionProviderCandidate = {
  slug: string
  name: string | null
  title: string | null
  visitCount: number
  weeksObserved: number
  locationNames: readonly string[]
  isProvider: boolean
  defaultChecked: boolean
}

export type RptSuggestionLocationHours = {
  locationSlug: string
  locationName: string
  timeZone: UsTimeZoneId
  timeZoneSource: RptSuggestionTimeZoneSource
  clockSources: readonly RptSuggestionClockSource[]
  mixedChannel: boolean
  proposedOpenedOn: string | null
  storedOpenedOn: string | null
  proposedOperatingSchedule: OperatingScheduleKey | null
  storedOperatingSchedule: OperatingScheduleKey | null
  weekdayWindows: readonly RptSuggestionWeekdayWindow[]
  existingWindows: readonly LocationHoursEntry[]
  existingWindowsThatWouldChange: readonly LocationHoursEntry[]
  hoursAction: RptSuggestionSetupAction
  scheduleAction: RptSuggestionSetupAction
  /** Local Monday that opens this site's 12-week window. */
  windowStart: string
  /** Local Monday that closes this site's 12-week window. */
  windowEnd: string
}

export type RptSuggestionAppointmentType = {
  slug: string
  name: string
  visitCount: number
  currentKey: QuiverAppointmentTypeKey | null
  suggestedKey: QuiverAppointmentTypeKey | null
  action: RptSuggestionSetupAction
}

export type RptSuggestionAssignment = {
  locationSlug: string
  locationName: string
  providerSlug: string
  providerName: string | null
  weeklyHours: number
  weekdayWindows: readonly RptSuggestionWeekdayWindow[]
  effectiveStart: string
  existingAssignmentSlug: string | null
  belowFloor: boolean
  defaultChecked: boolean
  action: RptSuggestionSetupAction
}

export type RptSetupSuggestionsDiagnostics = {
  eligibleVisitCount: number
  staffedVisitCount: number
  missingProviderIdCount: number
  noEndStampCount: number
  startedAtOnlyCount: number
  rowCapHit: boolean
  rowCap: number
}

export type RptSetupSuggestionsResponse = {
  windowStart: string
  windowEnd: string
  lookbackWeeks: number
  unrestrictedNonclinical: boolean
  providerCandidates: readonly RptSuggestionProviderCandidate[]
  locations: readonly RptSuggestionLocationHours[]
  appointmentTypes: readonly RptSuggestionAppointmentType[]
  assignments: readonly RptSuggestionAssignment[]
  diagnostics: RptSetupSuggestionsDiagnostics
}

const usTimeZoneField = z
  .string()
  .refine((v) => isUsTimeZoneId(v), { message: 'timeZone is not a supported US time zone' })

export const rptSetupSuggestionsQuerySchema = z
  .object({
    timeZoneByLocationSlug: z.record(z.string(), usTimeZoneField).optional(),
  })
  .strict()

export type RptSetupSuggestionsQuery = z.infer<typeof rptSetupSuggestionsQuerySchema>

const quiverTypeField = z
  .string()
  .refine((v) => isQuiverAppointmentTypeKey(v), { message: 'invalid Quiver appointment type' })

const operatingScheduleField = z
  .string()
  .refine((v) => isOperatingScheduleKey(v), { message: 'invalid operating schedule' })

export const applyRptSetupSuggestionsRequestSchema = z
  .object({
    confirmProviderSlugs: z.array(z.string().min(1)).max(500).optional(),
    locations: z
      .array(
        z
          .object({
            locationSlug: z.string().min(1),
            hoursAction: z.enum(['skip', 'replace']),
            scheduleAction: z.enum(['skip', 'replace']),
            timeZone: usTimeZoneField.optional(),
            openedOn: isoDateSchema.nullable().optional(),
            operatingSchedule: operatingScheduleField.nullable().optional(),
            hours: z.array(locationHoursEntrySchema).max(21).optional(),
          })
          .strict(),
      )
      .max(200)
      .optional(),
    appointmentTypes: z
      .array(
        z
          .object({
            slug: z.string().min(1),
            action: z.enum(['skip', 'replace']),
            quiverAppointmentTypeKey: quiverTypeField.nullable(),
          })
          .strict(),
      )
      .max(500)
      .optional(),
    assignments: z
      .array(
        z
          .object({
            locationSlug: z.string().min(1),
            providerSlug: z.string().min(1),
            action: z.enum(['skip', 'replace']),
            weeklyHours: z.number().positive().max(168),
            effectiveStart: isoDateSchema,
            effectiveEnd: isoDateSchema.nullable().optional(),
          })
          .strict()
          .superRefine(refineEffectiveRange),
      )
      .max(500)
      .optional(),
  })
  .strict()

export type ApplyRptSetupSuggestionsRequest = z.infer<typeof applyRptSetupSuggestionsRequestSchema>

export type ApplyRptSetupSuggestionsResponse = {
  providersConfirmed: number
  locationsUpdated: number
  appointmentTypesUpdated: number
  assignmentsCreated: number
  assignmentsPatched: number
}
