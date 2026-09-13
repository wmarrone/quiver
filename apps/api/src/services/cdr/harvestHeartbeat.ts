import { LostOrgIngestLeaseError } from './orgIngestLease'

export const HARVEST_HEARTBEAT_MIN_INTERVAL_MS = 30_000

export type HarvestHeartbeat = {
  tick: (force?: boolean) => Promise<void>
}

/**
 * Throttles harvest liveness writes. The stale sweeper keys off `updated_at`,
 * so a live long run must keep touching the run row (and renewing this org's
 * ingest lease) even when no kind has finished yet.
 */
export function createHarvestHeartbeat(
  flush: () => Promise<void>,
  minIntervalMs = HARVEST_HEARTBEAT_MIN_INTERVAL_MS,
): HarvestHeartbeat {
  let lastAt = 0
  return {
    async tick(force = false) {
      const now = Date.now()
      if (!force && now - lastAt < minIntervalMs) return
      try {
        await flush()
        lastAt = now
      } catch (err) {
        if (err instanceof LostOrgIngestLeaseError) throw err
        // Liveness writes must not fail the harvest. A transient DB or lease-renew
        // error four hours in would otherwise mark the patient kind failed, clear
        // a queued full walk, and leave the remaining patients unretried.
        console.error('CDR harvest heartbeat failed', err)
      }
    },
  }
}
