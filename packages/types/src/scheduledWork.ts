import { z } from 'zod'

/** Opaque kind slugs for the background work queue. */
export const SCHEDULED_WORK_KINDS = [
  'vcp.precompute',
  'vcp.recompute_visit_dates',
  'noah_es.drain_events',
  'rpt.patient_cohorts_recompute',
] as const

export type ScheduledWorkKind = (typeof SCHEDULED_WORK_KINDS)[number]

export const SCHEDULED_WORK_STATUSES = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'interrupted',
] as const

export type ScheduledWorkStatus = (typeof SCHEDULED_WORK_STATUSES)[number]

export type VisitDateRecomputePayload =
  | { scope: 'org' }
  | { scope: 'locations'; locationSlugs: string[] }

/** Public row for enqueue responses and the status card. No error text. */
export type ScheduledWorkItemResponse = {
  slug: string
  kind: ScheduledWorkKind
  status: ScheduledWorkStatus
  outcome: string | null
  attempt: number
  availableAt: string
  claimedAt: string | null
  finishedAt: string | null
}

export type ScheduledWorkStatusResponse = {
  items: ScheduledWorkItemResponse[]
}

/** Numeric handler counts stored on a finished work row. No strings and no PHI. */
export type ScheduledWorkResultCounts = Record<string, number>

export type OperatorBackgroundWorkItem = {
  slug: string
  orgSlug: string
  orgName: string
  kind: ScheduledWorkKind
  status: ScheduledWorkStatus
  outcome: string | null
  attempt: number
  availableAt: string
  claimedAt: string | null
  finishedAt: string | null
  lastError: string | null
  resultCounts: ScheduledWorkResultCounts | null
}

export type OperatorBackgroundWorkListResponse = {
  items: OperatorBackgroundWorkItem[]
}

export type OperatorPracticeLocation = {
  slug: string
  name: string
}

export type OperatorPracticeLocationsResponse = {
  locations: OperatorPracticeLocation[]
}

export type OperatorPlannerSnapshotEnqueueRequest = {
  orgSlug: string
  dryRun?: boolean
  receiptSlug?: string
}

export type OperatorPlannerSnapshotDryRunResponse = {
  receiptSlug: string
}

export type OperatorVisitDateEnqueueRequest =
  | { orgSlug: string; scope: 'org' }
  | { orgSlug: string; scope: 'locations'; locationSlugs: string[] }

export const operatorPlannerSnapshotEnqueueRequestSchema = z
  .object({
    orgSlug: z.string().min(1),
    dryRun: z.boolean().optional(),
    receiptSlug: z.string().min(1).optional(),
  })
  .strict()
  .refine((body) => !(body.dryRun === true && body.receiptSlug != null), {
    message: 'A dry run does not take a receipt',
  })

export const operatorVisitDateEnqueueRequestSchema = z.discriminatedUnion('scope', [
  z.object({ orgSlug: z.string().min(1), scope: z.literal('org') }).strict(),
  z
    .object({
      orgSlug: z.string().min(1),
      scope: z.literal('locations'),
      locationSlugs: z.array(z.string().min(1)).min(1),
    })
    .strict(),
])
