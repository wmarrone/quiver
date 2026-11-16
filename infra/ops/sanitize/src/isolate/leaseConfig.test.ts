import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  LEASE,
  REAP_INTERVAL_MINUTES,
  loadLease,
  leaseError,
  resolveLease,
  type LeaseConfig,
} from './leaseConfig.js'

function bad(overrides: Partial<LeaseConfig>): LeaseConfig {
  return { ...LEASE, ...overrides }
}

describe('lease config', () => {
  it('accepts the module defaults and refuses a bound that is out of range', () => {
    expect(leaseError(LEASE)).toBeNull()
    expect(loadLease()).toEqual(LEASE)
    process.env.SANITIZE_LEASE_N = '1'
    process.env.SANITIZE_LEASE_MAX = '1'
    process.env.SANITIZE_GRACE = '1'
    expect(loadLease()).toEqual(LEASE)
    delete process.env.SANITIZE_LEASE_N
    delete process.env.SANITIZE_LEASE_MAX
    delete process.env.SANITIZE_GRACE
    expect(leaseError(bad({ renewMs: 30_000 }))).toMatch(/renewal/)
    expect(leaseError(bad({ renewMs: LEASE.leaseMs }))).toMatch(/renewal/)
    expect(leaseError(bad({ leaseMs: LEASE.leaseMaxMs + 1, renewMs: 60_000 }))).toMatch(/lease/)
    expect(leaseError(bad({ leaseMaxMs: 31 * 60_000 }))).toMatch(/lease max/)
    expect(leaseError(bad({ graceMs: 4 * 60_000 }))).toMatch(/grace/)
    expect(leaseError(bad({ graceMs: 31 * 60_000 }))).toMatch(/grace/)
    expect(leaseError(bad({ hardMaxMs: LEASE.leaseMs }))).toMatch(/hard max/)
    expect(leaseError(bad({ hardMaxMs: 25 * 60 * 60_000 }))).toMatch(/hard max/)
    expect(leaseError(bad({ intervalMs: LEASE.graceMs + 1 }))).toMatch(/interval/)
    expect(() => loadLease(bad({ renewMs: 1 }))).toThrow(/renewal/)
  })

  it('falls back for the reaper and does not read the environment', () => {
    const resolved = resolveLease(bad({ renewMs: 1 }))
    expect(resolved.fault).toBe(true)
    expect(resolved.config).toEqual(LEASE)
    expect(resolveLease().fault).toBe(false)
    const source = readFileSync(fileURLToPath(new URL('./leaseConfig.ts', import.meta.url)), 'utf8')
    expect(source).not.toContain('process.env')
    const terraform = readFileSync(
      fileURLToPath(new URL('../../../../envs/sanitize/reaper.tf', import.meta.url)),
      'utf8',
    )
    expect(terraform).toContain(`rate(${REAP_INTERVAL_MINUTES} minutes)`)
  })
})
