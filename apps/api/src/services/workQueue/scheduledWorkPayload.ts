import { z } from 'zod'
import type { ScheduledWorkKind, VisitDateRecomputePayload } from '@quiver/types'

export const COHORT_RECOMPUTE_WORK_KIND = 'rpt.patient_cohorts_recompute' as const

export const WORK_QUEUE_MAX_INTERRUPTIONS = 3
export const WORK_QUEUE_HEARTBEAT_STALE_MS = 6 * 60 * 60 * 1000
/** A work-queue lease with no running row is abandoned. Shorter than the 6h lease TTL. */
export const WORK_QUEUE_ORPHAN_LEASE_MS = 60_000

const ERROR_CODE = /^[a-z0-9._-]{1,200}$/

/** Fixed codes only. Driver messages can echo a row value. */
export function sanitizeWorkErrorCode(code: string): string {
  const trimmed = code.trim().toLowerCase()
  return ERROR_CODE.test(trimmed) ? trimmed : 'handler_failed'
}

export function coalesceVisitDatePayload(
  current: VisitDateRecomputePayload,
  incoming: VisitDateRecomputePayload,
): VisitDateRecomputePayload {
  if (current.scope === 'org' || incoming.scope === 'org') {
    return { scope: 'org' }
  }
  return {
    scope: 'locations',
    locationSlugs: [...new Set([...current.locationSlugs, ...incoming.locationSlugs])],
  }
}

const visitDatePayloadSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('org') }).strict(),
  z
    .object({
      scope: z.literal('locations'),
      locationSlugs: z.array(z.string()),
    })
    .strict(),
])

/**
 * A missing or unknown scope is an empty location list, not org scope.
 * Org scope rewrites every visit; a corrupt row must not do that.
 */
export function parseVisitDatePayload(raw: unknown): VisitDateRecomputePayload {
  const parsed = visitDatePayloadSchema.safeParse(raw)
  if (!parsed.success) return { scope: 'locations', locationSlugs: [] }
  if (parsed.data.scope === 'org') return { scope: 'org' }
  return {
    scope: 'locations',
    locationSlugs: [...new Set(parsed.data.locationSlugs.filter((slug) => slug.length > 0))],
  }
}

export const cohortRecomputePayloadSchema = z
  .object({
    lockHolder: z.string().min(1).max(64),
    from: z.string().regex(/^\d{4}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}$/),
    actorUserId: z.number().int().nullable(),
    actorOrgId: z.number().int(),
    effectiveOrgId: z.number().int(),
    actingAsUserId: z.number().int().nullable(),
    oldVersion: z.number().int(),
    newVersion: z.number().int(),
    environment: z.string().min(1),
    commitSha: z.string().nullable(),
    runSlug: z.string().min(1).max(24),
  })
  .strict()

export type CohortRecomputePayload = z.infer<typeof cohortRecomputePayloadSchema>

/** VCP kinds are heavy. NOAH catch-up and cohort recompute are light and do not take a background lease. */
export function scheduledWorkWeight(kind: string): 'light' | 'heavy' | null {
  if (!isScheduledWorkKind(kind)) return null
  if (kind === 'noah_es.drain_events' || kind === COHORT_RECOMPUTE_WORK_KIND) return 'light'
  return 'heavy'
}

export function isScheduledWorkKind(value: string): value is ScheduledWorkKind {
  return (
    value === 'vcp.precompute' ||
    value === 'vcp.recompute_visit_dates' ||
    value === 'noah_es.drain_events' ||
    value === COHORT_RECOMPUTE_WORK_KIND
  )
}
