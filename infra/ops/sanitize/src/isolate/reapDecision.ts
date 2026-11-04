import { LEASE, type LeaseConfig } from './leaseConfig.js'

export type ReapAction = 'delete' | 'skip'

export interface ReapDecision {
  action: ReapAction
  reason: string
}

export interface ReapFacts {
  now: number
  createdAt: number | null
  status: string | undefined
  /** Parsed lease instant. Null when the tag is missing or not a date. */
  leaseAt: number | null
  leaseRead: 'ok' | 'missing' | 'unreadable' | 'failed'
  lookup: 'ok' | 'failed'
  matched: 'none' | 'running' | 'stopped' | 'stopping' | 'starting'
  stoppedAt: number | null
  stoppingAt: number | null
  /** Two tasks, a task newer than the clone, or a running match with no clone create time. */
  duplicate: boolean
}

function effectiveLease(facts: ReapFacts, config: LeaseConfig): number | null {
  if (facts.createdAt === null) return null
  if (facts.leaseRead === 'ok' && facts.leaseAt !== null) {
    return Math.min(
      facts.leaseAt,
      facts.now + config.leaseMaxMs,
      facts.createdAt + config.hardMaxMs,
    )
  }
  if (facts.leaseRead === 'missing' || facts.leaseRead === 'unreadable') return facts.createdAt
  return null
}

function lapsedReason(facts: ReapFacts): 'lease-lapsed' | 'garbage' {
  return facts.leaseRead === 'unreadable' ? 'garbage' : 'lease-lapsed'
}

/**
 * First match wins. A far-future lease is clamped and does not lapse on its own.
 * A failed task lookup deletes only a hard-max clone or a lease that was read and is past the grace.
 */
export function decideReap(facts: ReapFacts, config: LeaseConfig = LEASE): ReapDecision {
  if (facts.status === 'deleting') return { action: 'skip', reason: 'teardown-in-progress' }
  if (facts.createdAt === null) {
    if (facts.status === 'creating') return { action: 'skip', reason: 'creating' }
    return { action: 'delete', reason: 'hard-max' }
  }
  if (facts.now >= facts.createdAt + config.hardMaxMs)
    return { action: 'delete', reason: 'hard-max' }
  // A duplicate stays until the hard cap. A lapsed lease does not delete it.
  if (facts.duplicate) return { action: 'skip', reason: 'duplicate' }
  if (facts.lookup === 'failed') {
    if (facts.leaseRead === 'failed') return { action: 'skip', reason: 'starting' }
    const lease = effectiveLease(facts, config)
    if (lease !== null && facts.now >= lease + config.graceMs) {
      return { action: 'delete', reason: lapsedReason(facts) }
    }
    return { action: 'skip', reason: 'starting' }
  }
  if (facts.matched === 'running' && !facts.duplicate) return { action: 'skip', reason: 'live' }
  if (facts.matched === 'stopped' && facts.stoppedAt !== null) {
    if (facts.now >= facts.stoppedAt + config.graceMs)
      return { action: 'delete', reason: 'task-stopped' }
    return { action: 'skip', reason: 'stop-grace' }
  }
  if (facts.matched === 'stopping' && facts.stoppingAt !== null) {
    if (facts.now >= facts.stoppingAt + config.graceMs)
      return { action: 'delete', reason: 'task-stopped' }
    return { action: 'skip', reason: 'stop-grace' }
  }
  if (facts.matched === 'starting') {
    const lease = effectiveLease(facts, config)
    const oldEnough = facts.now >= facts.createdAt + config.graceMs
    const lapsed = lease !== null && facts.now >= lease + config.graceMs
    if (oldEnough && lapsed) return { action: 'delete', reason: lapsedReason(facts) }
    return { action: 'skip', reason: 'starting' }
  }
  if (facts.now >= facts.createdAt + config.leaseMaxMs + config.graceMs) {
    return { action: 'delete', reason: 'task-missing' }
  }
  return { action: 'skip', reason: 'starting' }
}
