import { z } from 'zod'
import {
  SUNO_FEED_KINDS,
  SUNO_INBOUND_DROP_STATUSES,
  SUNO_INBOUND_FAILURE_REASONS,
  SUNO_INBOUND_FILE_STATUSES,
  type SunoFeedKind,
  type SunoInboundDropKind,
  type SunoInboundDropStatus,
  type SunoInboundFailureReason,
  type SunoInboundFileStatus,
} from '../sunoFeed.js'

const sunoFeedKindSchema = z.enum(SUNO_FEED_KINDS as unknown as [SunoFeedKind, ...SunoFeedKind[]])
const sunoInboundDropKindSchema = z.enum([
  ...SUNO_FEED_KINDS,
  'unknown',
] as unknown as [SunoInboundDropKind, ...SunoInboundDropKind[]])
const sunoInboundDropStatusSchema = z.enum(
  SUNO_INBOUND_DROP_STATUSES as unknown as [SunoInboundDropStatus, ...SunoInboundDropStatus[]],
)
const sunoInboundFileStatusSchema = z.enum(
  SUNO_INBOUND_FILE_STATUSES as unknown as [SunoInboundFileStatus, ...SunoInboundFileStatus[]],
)
const sunoInboundFailureReasonSchema = z.enum(
  SUNO_INBOUND_FAILURE_REASONS as unknown as [SunoInboundFailureReason, ...SunoInboundFailureReason[]],
)

export const cdrInboundPracticeFileRowSchema = z
  .object({
    slug: z.string(),
    sunoPracticeId: z.string(),
    kind: sunoFeedKindSchema,
    splitS3Key: z.string(),
    rowCount: z.number().int().nonnegative(),
    minSourceUpdatedAt: z.string().nullable(),
    maxSourceUpdatedAt: z.string().nullable(),
    status: sunoInboundFileStatusSchema,
    orgSlug: z.string().nullable(),
    orgName: z.string().nullable(),
  })
  .strict()

export const cdrInboundDropRowSchema = z
  .object({
    slug: z.string(),
    sourceKey: z.string(),
    sourceVersionId: z.string(),
    kind: sunoInboundDropKindSchema,
    deliveryId: z.string().nullable(),
    objectBytes: z.number().int().nonnegative(),
    rowCount: z.number().int().nonnegative(),
    rowsUnassigned: z.number().int().nonnegative(),
    rowsMalformed: z.number().int().nonnegative(),
    practiceCount: z.number().int().nonnegative(),
    status: sunoInboundDropStatusSchema,
    failureReason: sunoInboundFailureReasonSchema.nullable(),
    receivedAt: z.string(),
    splitFinishedAt: z.string().nullable(),
    countMismatch: z.boolean(),
    files: z.array(cdrInboundPracticeFileRowSchema),
  })
  .strict()

export const cdrInboundMissingTypeWarningSchema = z
  .object({
    nightKey: z.string(),
    missingKinds: z.array(sunoFeedKindSchema),
    noDrop: z.boolean(),
  })
  .strict()

export const cdrInboundDropsResponseSchema = z
  .object({
    drops: z.array(cdrInboundDropRowSchema),
    missingTypeWarnings: z.array(cdrInboundMissingTypeWarningSchema),
    truncated: z.boolean(),
    listedCount: z.number().int().nonnegative(),
  })
  .strict()

export type CdrInboundPracticeFileRow = z.infer<typeof cdrInboundPracticeFileRowSchema>
export type CdrInboundDropRow = z.infer<typeof cdrInboundDropRowSchema>
export type CdrInboundMissingTypeWarning = z.infer<typeof cdrInboundMissingTypeWarningSchema>
export type CdrInboundDropsResponse = z.infer<typeof cdrInboundDropsResponseSchema>
