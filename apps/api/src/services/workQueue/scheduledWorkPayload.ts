import { z } from 'zod'
import type { ScheduledWorkKind, VisitDateRecomputePayload } from '@quiver/types'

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

/** VCP kinds are heavy. NOAH event catch-up is light and does not take a background lease. */
export function scheduledWorkWeight(kind: string): 'light' | 'heavy' | null {
  if (!isScheduledWorkKind(kind)) return null
  if (kind === 'noah_es.drain_events') return 'light'
  return 'heavy'
}

export function isScheduledWorkKind(value: string): value is ScheduledWorkKind {
  return (
    value === 'vcp.precompute' ||
    value === 'vcp.recompute_visit_dates' ||
    value === 'noah_es.drain_events'
  )
}
