import { z } from 'zod'
import { QUIVER_APPOINTMENT_TYPES } from '../quiverAppointmentTypes.js'
import {
  MARKETING_SUPPORT_LIST_ACTIVATION_CHANNELS,
  MARKETING_SUPPORT_LIST_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_EVENT_KEYS,
  MARKETING_SUPPORT_LIST_RUN_STATUSES,
  MARKETING_SUPPORT_LIST_STATUSES,
} from '../marketingSupportLists.js'
import { nameField, slugField } from './_fields.js'

const quiverTypeKeySchema = z.enum(
  QUIVER_APPOINTMENT_TYPES.map((t) => t.key) as [string, ...string[]],
)

const eventKeySchema = z.enum(MARKETING_SUPPORT_LIST_EVENT_KEYS)

const columnKeySchema = z.enum(MARKETING_SUPPORT_LIST_COLUMN_KEYS as [string, ...string[]])

const eventDelayPredicateSchema = z
  .object({
    type: z.literal('event_delay'),
    event: eventKeySchema,
    delayDays: z.number().int().min(0).max(3650),
  })
  .strict()

const appointmentStatusPredicateSchema = z
  .object({
    type: z.literal('appointment_status'),
    status: z.literal('completed'),
  })
  .strict()

const appointmentTypesPredicateSchema = z
  .object({
    type: z.literal('appointment_types'),
    mode: z.enum(['all', 'include', 'exclude']),
    quiverKeys: z.array(quiverTypeKeySchema).max(16),
  })
  .strict()

const ageMinPredicateSchema = z
  .object({
    type: z.literal('age_min'),
    years: z.number().int().min(0).max(130),
  })
  .strict()

const hasHearingAidFitPredicateSchema = z
  .object({
    type: z.literal('has_hearing_aid_fit'),
  })
  .strict()

const notReturnedPredicateSchema = z
  .object({
    type: z.literal('not_returned'),
  })
  .strict()

const noFutureAppointmentPredicateSchema = z
  .object({
    type: z.literal('no_future_appointment_within'),
    months: z.number().int().min(1).max(36),
  })
  .strict()

export const marketingSupportListPredicateSchema = z.discriminatedUnion('type', [
  eventDelayPredicateSchema,
  appointmentStatusPredicateSchema,
  appointmentTypesPredicateSchema,
  ageMinPredicateSchema,
  hasHearingAidFitPredicateSchema,
  notReturnedPredicateSchema,
  noFutureAppointmentPredicateSchema,
])

export const marketingSupportListFitSignalSchema = z.discriminatedUnion('type', [
  hasHearingAidFitPredicateSchema,
  eventDelayPredicateSchema,
])

export const marketingSupportListCriteriaSchema = z
  .object({
    version: z.literal(1),
    all: z.array(marketingSupportListPredicateSchema).max(32),
    fitSignalAny: z.array(marketingSupportListFitSignalSchema).max(8).optional(),
  })
  .strict()

export const marketingSupportListColumnSelectionSchema = z
  .array(columnKeySchema)
  .min(1)
  .max(MARKETING_SUPPORT_LIST_COLUMN_KEYS.length)

export const marketingSupportListStatusSchema = z.enum(MARKETING_SUPPORT_LIST_STATUSES)

export const createMarketingSupportListRequestSchema = z
  .object({
    name: nameField(120, 'name is required'),
    description: z.string().trim().max(2000).optional(),
    status: marketingSupportListStatusSchema.optional(),
    streamDedupe: z.boolean().optional(),
    criteria: marketingSupportListCriteriaSchema,
    columnKeys: marketingSupportListColumnSelectionSchema.optional(),
  })
  .strict()

export const patchMarketingSupportListRequestSchema = z
  .object({
    name: nameField(120, 'name is required').optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: marketingSupportListStatusSchema.optional(),
    streamDedupe: z.boolean().optional(),
    criteria: marketingSupportListCriteriaSchema.optional(),
    columnKeys: marketingSupportListColumnSelectionSchema.optional(),
  })
  .strict()

export const marketingSupportListPreviewRequestSchema = z
  .object({
    criteria: marketingSupportListCriteriaSchema,
    streamDedupe: z.boolean().optional(),
    sampleSize: z.number().int().min(1).max(25).optional(),
    evaluationAt: z.string().datetime().optional(),
  })
  .strict()

export const marketingSupportListRunRequestSchema = z
  .object({
    evaluationAt: z.string().datetime().optional(),
  })
  .strict()

export const marketingSupportListActivateRequestSchema = z
  .object({
    channel: z.enum(['manual', 'csv_manual']),
  })
  .strict()

export const marketingSupportListPreviewSampleSchema = z
  .object({
    patientSlug: slugField,
    displayName: z.string(),
    dateOfBirth: z.string().nullable(),
    triggerKey: z.string(),
    visitSlug: z.string().nullable(),
    visitTypeName: z.string().nullable(),
    visitScheduledAt: z.string().nullable(),
    deviceTypeCode: z.string().nullable(),
  })
  .strict()

export const marketingSupportListPreviewResponseSchema = z
  .object({
    count: z.number().int().min(0),
    sample: z.array(marketingSupportListPreviewSampleSchema),
    evaluationAt: z.string(),
    countStatus: z.enum(['complete', 'partial']),
  })
  .strict()

export const marketingSupportListSummarySchema = z
  .object({
    slug: slugField,
    name: z.string(),
    description: z.string().nullable(),
    status: marketingSupportListStatusSchema,
    streamDedupe: z.boolean(),
    memberCount: z.number().int().min(0),
    hitCount: z.number().int().min(0),
    activatedCount: z.number().int().min(0),
    lastRunAt: z.string().nullable(),
    lastRunSlug: z.string().nullable(),
    updatedAt: z.string(),
  })
  .strict()

export const marketingSupportListListResponseSchema = z
  .object({
    items: z.array(marketingSupportListSummarySchema),
  })
  .strict()

export const marketingSupportListDetailSchema = marketingSupportListSummarySchema.extend({
  criteria: marketingSupportListCriteriaSchema,
  columnKeys: marketingSupportListColumnSelectionSchema,
  plainEnglish: z.string(),
  createdAt: z.string(),
})

export const marketingSupportListMembershipItemSchema = z
  .object({
    slug: slugField,
    patientSlug: slugField,
    displayName: z.string(),
    triggerKey: z.string(),
    hitAt: z.string(),
    activatedAt: z.string().nullable(),
    activationChannel: z.enum(MARKETING_SUPPORT_LIST_ACTIVATION_CHANNELS).nullable(),
    visitSlug: z.string().nullable(),
    visitTypeName: z.string().nullable(),
    visitScheduledAt: z.string().nullable(),
  })
  .strict()

export const marketingSupportListMembershipListResponseSchema = z
  .object({
    items: z.array(marketingSupportListMembershipItemSchema),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
  })
  .strict()

export const marketingSupportListRunItemSchema = z
  .object({
    slug: slugField,
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    evaluationAt: z.string(),
    matchCount: z.number().int().min(0),
    newHitCount: z.number().int().min(0),
    status: z.enum(MARKETING_SUPPORT_LIST_RUN_STATUSES),
    errorCode: z.string().nullable(),
  })
  .strict()

export const marketingSupportListRunListResponseSchema = z
  .object({
    items: z.array(marketingSupportListRunItemSchema),
  })
  .strict()

export const marketingSupportListRunResponseSchema = z
  .object({
    run: marketingSupportListRunItemSchema,
    preview: marketingSupportListPreviewResponseSchema,
  })
  .strict()

export const marketingSupportListColumnsResponseSchema = z
  .object({
    columns: z.array(
      z
        .object({
          key: columnKeySchema,
          token: z.string(),
          header: z.string(),
          source: z.enum(['patient', 'visit', 'device', 'location', 'provider']),
          phiClass: z.enum(['identity', 'contact', 'clinical', 'flag']),
        })
        .strict(),
    ),
    defaultKeys: z.array(columnKeySchema),
  })
  .strict()

export const defaultMarketingSupportListColumnKeys = [...MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS]
