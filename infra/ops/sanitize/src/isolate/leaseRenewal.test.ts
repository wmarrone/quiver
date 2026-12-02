import { AddTagsToResourceCommand } from '@aws-sdk/client-rds'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import { LEASE } from './leaseConfig.js'
import { startLeaseRenewal } from './leaseRenewal.js'

describe('lease renewal', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renews the cluster and the instance, and a miss does not fail the run', async () => {
    vi.useFakeTimers()
    const sent: string[] = []
    let fail = true
    const rds = {
      send: async (command: { constructor: { name: string } }) => {
        sent.push(command.constructor.name)
        if (fail) throw new Error('denied')
      },
    }
    const stop = startLeaseRenewal({
      rds: rds as never,
      clusterArn: 'arn:aws:rds:us-east-2:1:cluster:quiver-sanitize-20261028-abcd1234',
      instanceArn: 'arn:aws:rds:us-east-2:1:db:quiver-sanitize-20261028-abcd1234-1',
      runId: '20261028-abcd1234',
      cloneId: 'quiver-sanitize-20261028-abcd1234',
      now: () => new Date('2026-10-28T12:00:00Z'),
    })
    await vi.advanceTimersByTimeAsync(LEASE.renewMs)
    expect(sent[0]).toBe(AddTagsToResourceCommand.name)
    fail = false
    await vi.advanceTimersByTimeAsync(LEASE.renewMs)
    expect(sent.length).toBeGreaterThan(2)
    stop()
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    const withProgress = startLeaseRenewal({
      rds: rds as never,
      clusterArn: 'arn:aws:rds:us-east-2:1:cluster:quiver-sanitize-20261028-abcd1234',
      instanceArn: 'arn:aws:rds:us-east-2:1:db:quiver-sanitize-20261028-abcd1234-1',
      runId: '20261028-abcd1234',
      cloneId: 'quiver-sanitize-20261028-abcd1234',
      now: () => new Date('2026-10-28T12:00:00Z'),
      progress: () => ({
        phase: 'assign',
        table: 'org',
        rows_done: 1,
        rows_total: 2,
        rows_per_s: 3,
      }),
    })
    await vi.advanceTimersByTimeAsync(LEASE.renewMs)
    const fields = spy.mock.calls.find((call) => call[0] === 'lease renewed')?.[1] as {
      phase?: string
      rows_done?: number
    }
    expect(fields.phase).toBe('assign')
    expect(fields.rows_done).toBe(1)
    withProgress()
    const quiet = startLeaseRenewal({
      rds: rds as never,
      clusterArn: 'arn:aws:rds:us-east-2:1:cluster:quiver-sanitize-20261028-abcd1234',
      instanceArn: 'arn:aws:rds:us-east-2:1:db:quiver-sanitize-20261028-abcd1234-1',
      runId: '20261028-abcd1234',
      cloneId: 'quiver-sanitize-20261028-abcd1234',
      now: () => new Date('2026-10-28T12:00:00Z'),
      progress: () => undefined,
    })
    await vi.advanceTimersByTimeAsync(LEASE.renewMs)
    quiet()
    spy.mockRestore()
    const plain = startLeaseRenewal({
      rds: rds as never,
      clusterArn: 'arn:aws:rds:us-east-2:1:cluster:quiver-sanitize-20261028-abcd1234',
      instanceArn: 'arn:aws:rds:us-east-2:1:db:quiver-sanitize-20261028-abcd1234-1',
      runId: '20261028-abcd1234',
      cloneId: 'quiver-sanitize-20261028-abcd1234',
    })
    await vi.advanceTimersByTimeAsync(LEASE.renewMs)
    plain()
    const before = sent.length
    await vi.advanceTimersByTimeAsync(LEASE.renewMs)
    expect(sent.length).toBe(before)
  })
})
