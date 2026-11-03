import { AddTagsToResourceCommand } from '@aws-sdk/client-rds'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
