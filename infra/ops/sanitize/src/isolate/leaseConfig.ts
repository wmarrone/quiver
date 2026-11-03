/** Lease bounds. Not environment variables and not task overrides. */
export const LEASE_MINUTES = 30
export const LEASE_MAX_MINUTES = 30
export const RENEW_MINUTES = 10
export const STOP_GRACE_MINUTES = 15
export const HARD_MAX_HOURS = 24
export const REAP_INTERVAL_MINUTES = 15

const MINUTE = 60_000

export interface LeaseConfig {
  leaseMs: number
  leaseMaxMs: number
  renewMs: number
  graceMs: number
  hardMaxMs: number
  intervalMs: number
}

export const LEASE: LeaseConfig = {
  leaseMs: LEASE_MINUTES * MINUTE,
  leaseMaxMs: LEASE_MAX_MINUTES * MINUTE,
  renewMs: RENEW_MINUTES * MINUTE,
  graceMs: STOP_GRACE_MINUTES * MINUTE,
  hardMaxMs: HARD_MAX_HOURS * 60 * MINUTE,
  intervalMs: REAP_INTERVAL_MINUTES * MINUTE,
}

/** Returns an error string, or null when the bounds hold. */
export function leaseError(config: LeaseConfig): string | null {
  const minute = MINUTE
  if (config.renewMs < minute || config.renewMs >= config.leaseMs / 2)
    return 'renewal is out of range'
  if (config.renewMs >= config.leaseMs || config.leaseMs > config.leaseMaxMs)
    return 'lease is out of range'
  if (config.leaseMaxMs > 30 * minute) return 'lease max is out of range'
  if (config.graceMs < 5 * minute || config.graceMs > 30 * minute) return 'grace is out of range'
  if (config.hardMaxMs <= config.leaseMs || config.hardMaxMs > 24 * 60 * minute)
    return 'hard max is out of range'
  if (config.intervalMs > config.graceMs) return 'interval is out of range'
  return null
}

export function loadLease(candidate: LeaseConfig = LEASE): LeaseConfig {
  const error = leaseError(candidate)
  if (error !== null) throw new Error(error)
  return candidate
}

/** The reaper keeps going on a bad candidate and reports the fault. Start refuses instead. */
export function resolveLease(candidate: LeaseConfig = LEASE): {
  config: LeaseConfig
  fault: boolean
} {
  try {
    return { config: loadLease(candidate), fault: false }
  } catch {
    return { config: LEASE, fault: true }
  }
}
