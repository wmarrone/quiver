import { z } from 'zod'
import {
  SUNO_FEED_IMPORT_STATUSES,
  SUNO_FEED_KINDS,
  SUNO_INBOUND_DROP_STATUSES,
  SUNO_INBOUND_FAILURE_REASONS,
  SUNO_INBOUND_FILE_STATUSES,
  type SunoFeedImportStatus,
  type SunoFeedKind,
  type SunoInboundDropStatus,
  type SunoInboundFailureReason,
  type SunoInboundFileStatus,
} from '../sunoFeed.js'

const sunoFeedKindSchema = z.enum(SUNO_FEED_KINDS as unknown as [SunoFeedKind, ...SunoFeedKind[]])
const sunoInboundFileStatusSchema = z.enum(
  SUNO_INBOUND_FILE_STATUSES as unknown as [SunoInboundFileStatus, ...SunoInboundFileStatus[]],
)
const sunoInboundDropStatusSchema = z.enum(
  SUNO_INBOUND_DROP_STATUSES as unknown as [SunoInboundDropStatus, ...SunoInboundDropStatus[]],
)
const sunoInboundFailureReasonSchema = z.enum(
  SUNO_INBOUND_FAILURE_REASONS as unknown as [SunoInboundFailureReason, ...SunoInboundFailureReason[]],
)
const sunoFeedImportStatusSchema = z.enum(
  SUNO_FEED_IMPORT_STATUSES as unknown as [SunoFeedImportStatus, ...SunoFeedImportStatus[]],
)

export const orgEhrPipelineFileWaitSchema = z.enum([
  'parent_not_consumed',
  'patient_gate_closed',
  'billing_remap_pending',
  'drop_not_ok',
  'older_window_pending',
])

export type OrgEhrPipelineFileWait = z.infer<typeof orgEhrPipelineFileWaitSchema>

export const orgEhrInboundFileRowSchema = z
  .object({
    slug: z.string(),
    kind: sunoFeedKindSchema,
    status: sunoInboundFileStatusSchema,
    dropStatus: sunoInboundDropStatusSchema.nullable(),
    dropFailureReason: sunoInboundFailureReasonSchema.nullable(),
    importStatus: sunoFeedImportStatusSchema.nullable(),
    rowCount: z.number().int().nonnegative(),
    appliedRowCount: z.number().int().nonnegative().nullable(),
    deferredRowCount: z.number().int().nonnegative().nullable(),
    rowErrorCount: z.number().int().nonnegative().nullable(),
    unattachedRowCount: z.number().int().nonnegative().nullable(),
    importCursorRow: z.number().int().nonnegative().nullable(),
    minSourceUpdatedAt: z.string().nullable(),
    maxSourceUpdatedAt: z.string().nullable(),
    importedAt: z.string().nullable(),
    receivedAt: z.string(),
    deliveryId: z.string().nullable(),
    nightKey: z.string().nullable(),
    wait: orgEhrPipelineFileWaitSchema.nullable(),
  })
  .strict()

export const orgEhrInboundFilesResponseSchema = z
  .object({
    files: z.array(orgEhrInboundFileRowSchema),
    /** Consumed-history cap only. Open and gap are never dropped. */
    truncated: z.boolean(),
    /** Consumed rows in the 90-day window before the cap. */
    listedCount: z.number().int().nonnegative(),
    /** Non-PHI; set when the inbound-file read failed. */
    error: z.string().nullable().optional(),
  })
  .strict()

export type OrgEhrInboundFileRow = z.infer<typeof orgEhrInboundFileRowSchema>
export type OrgEhrInboundFilesResponse = z.infer<typeof orgEhrInboundFilesResponseSchema>
