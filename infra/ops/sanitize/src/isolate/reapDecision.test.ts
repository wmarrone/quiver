import { describe, expect, it } from 'vitest'
import { LEASE } from './leaseConfig.js'
import { decideReap, type ReapFacts } from './reapDecision.js'

const now = Date.parse('2026-10-28T12:00:00Z')
const minute = 60_000

function facts(overrides: Partial<ReapFacts> = {}): ReapFacts {
  return {
    now,
    createdAt: now - 10 * minute,
    status: 'available',
    leaseAt: now + 20 * minute,
    leaseRead: 'ok',
    lookup: 'ok',
    matched: 'none',
    stoppedAt: null,
    stoppingAt: null,
    duplicate: false,
    ...overrides,
  }
}

describe('reap decision', () => {
  it('applies the delete rules in order', () => {
    expect(decideReap(facts({ status: 'deleting' })).reason).toBe('teardown-in-progress')
    expect(decideReap(facts({ createdAt: null, status: 'creating' })).reason).toBe('creating')
    expect(decideReap(facts({ createdAt: null, status: 'available' }))).toEqual({
      action: 'delete',
      reason: 'hard-max',
    })
    expect(decideReap(facts({ createdAt: now - LEASE.hardMaxMs })).reason).toBe('hard-max')
    expect(decideReap(facts({ matched: 'running', leaseAt: now - LEASE.graceMs * 2 })).reason).toBe(
      'live',
    )
    expect(decideReap(facts({ matched: 'stopped', stoppedAt: now - LEASE.graceMs })).reason).toBe(
      'task-stopped',
    )
    expect(decideReap(facts({ matched: 'stopped', stoppedAt: now - minute })).reason).toBe(
      'stop-grace',
    )
    expect(decideReap(facts({ matched: 'stopping', stoppingAt: now - LEASE.graceMs })).reason).toBe(
      'task-stopped',
    )
    expect(decideReap(facts({ matched: 'stopping', stoppingAt: now })).reason).toBe('stop-grace')
    expect(
      decideReap(facts({ matched: 'stopping', stoppingAt: null, createdAt: now - minute })).reason,
    ).toBe('starting')
    expect(
      decideReap(
        facts({
          matched: 'starting',
          createdAt: now - LEASE.graceMs,
          leaseAt: now - LEASE.graceMs,
        }),
      ).reason,
    ).toBe('lease-lapsed')
    expect(decideReap(facts({ matched: 'starting' })).reason).toBe('starting')
    expect(decideReap(facts({ createdAt: now - (LEASE.leaseMaxMs + LEASE.graceMs) })).reason).toBe(
      'task-missing',
    )
    expect(
      decideReap(
        facts({
          duplicate: true,
          matched: 'running',
          createdAt: now - (LEASE.leaseMaxMs + LEASE.graceMs),
        }),
      ),
    ).toEqual({ action: 'skip', reason: 'duplicate' })
    expect(
      decideReap(
        facts({
          duplicate: true,
          matched: 'stopped',
          stoppedAt: now - LEASE.graceMs,
          createdAt: now - (LEASE.leaseMaxMs + LEASE.graceMs),
        }),
      ),
    ).toEqual({ action: 'skip', reason: 'duplicate' })
    expect(decideReap(facts({ duplicate: true, createdAt: now - LEASE.hardMaxMs })).reason).toBe(
      'hard-max',
    )
    expect(
      decideReap(facts({ createdAt: now - (LEASE.leaseMaxMs + LEASE.graceMs - minute) })).reason,
    ).toBe('starting')
  })

  it('does not lapse a far-future lease and treats a bad tag as garbage', () => {
    const future = decideReap(
      facts({ leaseAt: now + 7 * 24 * 60 * minute, matched: 'none', createdAt: now - minute }),
    )
    expect(future.reason).not.toBe('lease-lapsed')
    expect(
      decideReap(
        facts({
          lookup: 'failed',
          leaseRead: 'unreadable',
          leaseAt: null,
          createdAt: now - LEASE.graceMs - minute,
        }),
      ).reason,
    ).toBe('garbage')
    expect(
      decideReap(
        facts({
          lookup: 'failed',
          leaseRead: 'missing',
          leaseAt: null,
          createdAt: now - LEASE.graceMs - minute,
        }),
      ).reason,
    ).toBe('lease-lapsed')
    expect(decideReap(facts({ lookup: 'failed', leaseRead: 'failed' })).reason).toBe('starting')
    expect(decideReap(facts({ lookup: 'failed', leaseAt: now + LEASE.leaseMaxMs })).reason).toBe(
      'starting',
    )
    expect(
      decideReap(
        facts({
          matched: 'starting',
          leaseRead: 'unreadable',
          leaseAt: null,
          createdAt: now - LEASE.graceMs - minute,
        }),
      ).reason,
    ).toBe('garbage')
  })

  it('deletes at the hard cap even with a far-future lease and a running task', () => {
    expect(
      decideReap(
        facts({
          createdAt: now - LEASE.hardMaxMs,
          matched: 'running',
          leaseAt: now + 365 * 24 * 60 * minute,
        }),
      ).reason,
    ).toBe('hard-max')
  })

  it('deletes a task-less clone at 46 minutes and keeps it at 44', () => {
    const absent = { matched: 'none' as const, leaseAt: now + 365 * 24 * 60 * minute }
    expect(decideReap(facts({ ...absent, createdAt: now - 46 * minute })).reason).toBe(
      'task-missing',
    )
    expect(decideReap(facts({ ...absent, createdAt: now - 44 * minute })).reason).toBe('starting')
  })

  it('deletes one interval past the hard cap and after a failed teardown window', () => {
    const past = now - LEASE.hardMaxMs - LEASE.intervalMs
    expect(decideReap(facts({ createdAt: past, matched: 'running' })).reason).toBe('hard-max')
    expect(decideReap(facts({ createdAt: null, status: 'available' })).reason).toBe('hard-max')
  })
})
