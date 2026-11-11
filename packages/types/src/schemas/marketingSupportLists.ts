import { z } from 'zod'
import { QUIVER_APPOINTMENT_TYPES } from '../quiverAppointmentTypes.js'
import {
  MARKETING_SUPPORT_LIST_ACTIVATION_CHANNELS,
  MARKETING_SUPPORT_LIST_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_DEFAULT_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT,
  MARKETING_SUPPORT_LIST_EVENT_KEYS,
  MARKETING_SUPPORT_LIST_RUN_STATUSES,
  MARKETING_SUPPORT_LIST_STATUSES,
  normalizeEmailDomainPattern,
  type MarketingSupportListColumnKey,
} from '../marketingSupportLists.js'
import {
  containsDisallowedMarketingListNameCharacter,
  MARKETING_LIST_NAME_MAX_CODE_POINTS,
} from '../marketingListName.js'
import { emailField, slugField } from './_fields.js'

const quiverTypeKeySchema = z.enum(
  QUIVER_APPOINTMENT_TYPES.map((t) => t.key) as [string, ...string[]],
)

const eventKeySchema = z.enum(MARKETING_SUPPORT_LIST_EVENT_KEYS)

const columnKeySchema = z.enum(
  MARKETING_SUPPORT_LIST_COLUMN_KEYS as [
    MarketingSupportListColumnKey,
    ...MarketingSupportListColumnKey[],
  ],
)

const eventDelayPredicateSchema = z
  .object({
    type: z.literal('event_delay'),
    event: eventKeySchema,
    delayDays: z.number().int().min(0).max(3650),
    maxDelayDays: z.number().int().min(0).max(3650).optional(),
  })
  .strict()
  .refine(
    (predicate) => predicate.maxDelayDays == null || predicate.maxDelayDays >= predicate.delayDays,
    {
      message: 'maxDelayDays must be at least delayDays',
      path: ['maxDelayDays'],
    },
  )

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

const emailDomainPatternSchema = z.string().transform((raw, ctx) => {
  const normalized = normalizeEmailDomainPattern(raw)
  if (normalized == null) {
    ctx.addIssue({ code: 'custom', message: 'domain must be a valid email domain' })
    return z.NEVER
  }
  return normalized
})

const excludeEmailDomainsPredicateSchema = z
  .object({
    type: z.literal('exclude_email_domains'),
    domains: z.array(emailDomainPatternSchema).max(MARKETING_SUPPORT_LIST_EMAIL_DOMAIN_LIMIT),
    excludeMissingEmail: z.boolean(),
  })
  .strict()
  .refine((predicate) => predicate.domains.length > 0 || predicate.excludeMissingEmail, {
    message: 'Add a domain or exclude patients with no email',
    path: ['domains'],
  })

export const marketingSupportListPredicateSchema = z.discriminatedUnion('type', [
  eventDelayPredicateSchema,
  appointmentStatusPredicateSchema,
  appointmentTypesPredicateSchema,
  ageMinPredicateSchema,
  hasHearingAidFitPredicateSchema,
  notReturnedPredicateSchema,
  noFutureAppointmentPredicateSchema,
  excludeEmailDomainsPredicateSchema,
])

export const marketingSupportListCriteriaSchema = z
  .object({
    version: z.literal(1),
    all: z.array(marketingSupportListPredicateSchema).max(32),
  })
  .strict()

export const marketingSupportListColumnSelectionSchema = z
  .array(columnKeySchema)
  .min(1)
  .max(MARKETING_SUPPORT_LIST_COLUMN_KEYS.length)

export const marketingSupportListStatusSchema = z.enum(MARKETING_SUPPORT_LIST_STATUSES)

const webhookHeaderWriteSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/),
    value: z.string().max(2000).optional(),
  })
  .strict()

export const marketingSupportListWebhookWriteSchema = z
  .object({
    url: z.string().trim().min(1).max(2048),
    method: z.enum(['GET', 'POST']),
    template: z.string().max(8000),
    headers: z.array(webhookHeaderWriteSchema).max(20),
  })
  .strict()

/**
 * Trim and NFC only. Length is Unicode code points, not UTF-16 units.
 * Internal spaces stay. Display collapsing lives on `marketingListDisplayName`.
 */
export const marketingListNameField = z
  .string()
  .transform((raw) => raw.trim().normalize('NFC'))
  .refine((value) => Array.from(value).length >= 1, { message: 'name is required' })
  .refine((value) => Array.from(value).length <= MARKETING_LIST_NAME_MAX_CODE_POINTS, {
    message: 'name is too long',
  })
  .refine((value) => !containsDisallowedMarketingListNameCharacter(value), {
    message: 'name contains characters that are not allowed',
  })

export const marketingGuestGrantSlugSchema = slugField

export const marketingGuestEmailStartRequestSchema = z.object({
  grantSlug: marketingGuestGrantSlugSchema,
})

export const marketingGuestVerifyRequestSchema = z.object({
  grantSlug: marketingGuestGrantSlugSchema,
  attemptId: z.string(),
  code: z.string(),
})

/**
 * Repeated `runSlug` values collapse to the first occurrence, then the list
 * must be at most 100. Absent is an empty selection.
 */
const marketingGuestRunSlugQuery = z
  .union([slugField, z.array(slugField)])
  .optional()
  .transform((value): string[] => {
    const list = value == null ? [] : Array.isArray(value) ? value : [value]
    const seen = new Set<string>()
    const unique: string[] = []
    for (const slug of list) {
      if (seen.has(slug)) continue
      seen.add(slug)
      unique.push(slug)
    }
    return unique
  })
  .refine((slugs) => slugs.length <= 100)

/** Only the string `1`, once. Absent means false. Any other value fails. */
const marketingGuestEarlierItemsQuery = z
  .literal('1')
  .optional()
  .transform((value) => value === '1')

export const marketingGuestCsvQuerySchema = z.object({
  grantSlug: marketingGuestGrantSlugSchema,
  runSlug: marketingGuestRunSlugQuery,
  earlierItems: marketingGuestEarlierItemsQuery,
})

const marketingGuestRunRowSchema = z
  .object({
    runSlug: slugField,
    evaluationAt: z.string().datetime(),
    snapshotLiveCount: z.number().int().nonnegative(),
    downloadedByYou: z.boolean(),
  })
  .strict()

const marketingGuestEarlierItemsSchema = z
  .object({
    snapshotLiveCount: z.number().int().nonnegative(),
    downloadedByYou: z.boolean(),
  })
  .strict()

export const marketingGuestRunsResponseSchema = z
  .object({
    runs: z.array(marketingGuestRunRowSchema),
    earlierItems: marketingGuestEarlierItemsSchema.nullable(),
    lastDownloadedAt: z.string().datetime().nullable(),
  })
  .strict()

/** The picker's chosen runs. Absent on a full-list download. */
export const marketingGuestDownloadSelectionSchema = z
  .object({
    runSlugs: z.array(slugField),
    earlierItems: z.boolean(),
  })
  .strict()

export const marketingGuestStartResponseSchema = z.object({
  grantSlug: slugField,
  listName: z.string().optional(),
})

export const createMarketingSupportListRequestSchema = z
  .object({
    name: marketingListNameField,
    description: z.string().trim().max(2000).optional(),
    status: marketingSupportListStatusSchema.optional(),
    streamDedupe: z.boolean().optional(),
    criteria: marketingSupportListCriteriaSchema,
    columnKeys: marketingSupportListColumnSelectionSchema.optional(),
    webhook: marketingSupportListWebhookWriteSchema.nullable().optional(),
  })
  .strict()

export const patchMarketingSupportListRequestSchema = z
  .object({
    name: marketingListNameField.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: marketingSupportListStatusSchema.optional(),
    streamDedupe: z.boolean().optional(),
    criteria: marketingSupportListCriteriaSchema.optional(),
    columnKeys: marketingSupportListColumnSelectionSchema.optional(),
    webhook: marketingSupportListWebhookWriteSchema.nullable().optional(),
  })
  .strict()

export const marketingSupportListPreviewRequestSchema = z
  .object({
    criteria: marketingSupportListCriteriaSchema,
    streamDedupe: z.boolean().optional(),
    columnKeys: marketingSupportListColumnSelectionSchema.optional(),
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
    cells: z.record(z.string(), z.string()),
  })
  .strict()

export const marketingSupportListPreviewResponseSchema = z
  .object({
    count: z.number().int().min(0),
    sample: z.array(marketingSupportListPreviewSampleSchema),
    evaluationAt: z.string(),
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
    webhookConfigured: z.boolean(),
    openDownloadGrantCount: z.number().int().min(0),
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
  webhookUrl: z.string().nullable(),
  webhookMethod: z.enum(['GET', 'POST']).nullable(),
  webhookTemplate: z.string().nullable(),
  webhookHeaderNames: z.array(z.string()),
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
    actorSlug: z.string().nullable(),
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

export const marketingSupportListWebhookSendRequestSchema = z
  .object({
    memberSlugs: z.array(slugField).max(500).optional(),
  })
  .strict()

export const marketingSupportListWebhookSendResponseSchema = z
  .object({
    sent: z.number().int().min(0),
    failed: z.number().int().min(0),
    remaining: z.number().int().min(0),
  })
  .strict()

export const marketingSupportListWebhookPreviewRequestSchema = z
  .object({
    template: z.string().max(8000),
    criteria: marketingSupportListCriteriaSchema,
    streamDedupe: z.boolean().optional(),
    columnKeys: marketingSupportListColumnSelectionSchema,
    listSlug: slugField.optional(),
  })
  .strict()

export const marketingSupportListWebhookPreviewResponseSchema = z
  .object({
    body: z.string(),
  })
  .strict()

export const marketingSupportListBulkActivateRequestSchema = z
  .object({
    memberSlugs: z.array(slugField).min(1).max(200),
    channel: z.enum(['manual', 'csv_manual']),
  })
  .strict()

export const marketingSupportListDownloadStatusSchema = z.enum([
  'pending',
  'verified',
  'downloaded',
  'revoked',
  'expired',
])

export const marketingSupportListDownloadInviteRequestSchema = z
  .object({
    emails: z.array(emailField).min(1),
  })
  .strict()

export const marketingSupportListDownloadIssueItemSchema = z
  .object({
    slug: slugField,
    maskedEmail: z.string(),
    issuedAt: z.string(),
    expiresAt: z.string(),
    status: marketingSupportListDownloadStatusSchema,
  })
  .strict()

export const marketingSupportListDownloadIssueResponseSchema = z
  .object({
    items: z.array(marketingSupportListDownloadIssueItemSchema),
    /** Normalized addresses whose mail threw. Those grants are revoked so they can be sent again. */
    unsent: z.array(emailField),
  })
  .strict()

export const marketingSupportListDownloadItemSchema = z
  .object({
    slug: slugField,
    maskedEmail: z.string().nullable(),
    issuedAt: z.string(),
    expiresAt: z.string(),
    status: marketingSupportListDownloadStatusSchema,
  })
  .strict()

export const marketingSupportListDownloadListResponseSchema = z
  .object({
    items: z.array(marketingSupportListDownloadItemSchema),
  })
  .strict()

export const marketingSupportListDeliveryItemSchema = z
  .object({
    slug: slugField,
    kind: z.enum(['csv', 'webhook', 'otp']),
    status: z.enum(['completed', 'failed', 'issued']),
    rowCount: z.number().int().min(0),
    errorCode: z.string().nullable(),
    createdAt: z.string(),
  })
  .strict()

export const marketingSupportListDeliveryListResponseSchema = z
  .object({
    items: z.array(marketingSupportListDeliveryItemSchema),
  })
  .strict()
