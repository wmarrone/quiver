import { readFileSync } from 'node:fs'
import {
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RDSClient,
  type DBCluster,
} from '@aws-sdk/client-rds'
import { type AwsClientStub, mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import { LEASE } from './leaseConfig.js'
import { isExpiredClone, reapExpiredClones } from './reaper.js'
import { teardownClone } from './teardown.js'

const now = new Date('2026-10-28T12:00:00Z')

function cluster(
  id: string,
  ttl: string,
  tag = true,
  createdAt = '2026-10-28T11:50:00Z',
): DBCluster {
  return {
    DBClusterIdentifier: id,
    Status: 'available',
    ClusterCreateTime: new Date(createdAt),
    TagList: [
      ...(tag ? [{ Key: 'quiver:sanitize-clone', Value: 'true' }] : []),
      { Key: 'quiver:ttl', Value: ttl },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: `${id}-1` }],
  }
}

function resetRds(rds: AwsClientStub<RDSClient>): void {
  rds.reset()
  rds.on(DescribeDBInstancesCommand).resolves({ DBInstances: [] })
}

describe('reaper (QVR-19-AC18)', () => {
  const rds = mockClient(RDSClient)

  it('deletes through the shared teardown helper', () => {
    const source = readFileSync(new URL('./reaper.ts', import.meta.url), 'utf8')
    expect(source).toContain("from './teardown.js'")
    expect(source).not.toContain('DeleteDBClusterCommand')
  })

  it('deletes a sanitize clone whose ttl is past and leaves the others', async () => {
    resetRds(rds)
    const expired = cluster(
      'quiver-sanitize-20261028-abcd1234',
      '2026-10-28T10:00:00Z',
      true,
      '2026-10-28T10:00:00Z',
    )
    const fresh = cluster('quiver-sanitize-20261028-bbbbbbbb', '2026-10-28T18:00:00Z')
    const untagged = cluster('quiver-sanitize-20261028-cccccccc', '2026-10-28T10:00:00Z', false)
    expect(isExpiredClone(cluster('quiver-prod-aurora', '2020-01-01T00:00:00Z'), now)).toBe(false)
    expect(isExpiredClone({}, now)).toBe(false)
    expect(
      isExpiredClone(cluster('quiver-sanitize-20261028-bbbbbbbb', '2026-10-28T18:00:00Z'), now),
    ).toBe(false)
    expect(isExpiredClone({ DBClusterIdentifier: 'aurora' }, now)).toBe(false)
    expect(
      isExpiredClone(
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
          TagList: [{ Key: 'quiver:sanitize-clone', Value: 'true' }],
        },
        now,
      ),
    ).toBe(true)
    rds.on(DescribeDBClustersCommand).callsFake((input) => {
      if (!input.DBClusterIdentifier) return { DBClusters: [expired, fresh, untagged] }
      return { DBClusters: [expired] }
    })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const deleted = await reapExpiredClones(new RDSClient({}), now)
    expect(deleted).toEqual(['quiver-sanitize-20261028-abcd1234'])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(1)
  })

  it('treats an already-missing clone as torn down', async () => {
    resetRds(rds)
    rds.on(DescribeDBClustersCommand).rejects({ name: 'DBClusterNotFoundFault' })
    await teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234')
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
    resetRds(rds)
    rds
      .on(DescribeDBClustersCommand)
      .resolves({ DBClusters: [{ DBClusterMembers: [{ DBInstanceIdentifier: 'i' }] }] })
    rds.on(DeleteDBInstanceCommand).rejects(new Error('instance denied'))
    await expect(
      teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234'),
    ).rejects.toThrow(/instance denied/)
    resetRds(rds)
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [{}] })
    rds.on(DeleteDBClusterCommand).rejects(new Error('cluster denied'))
    await expect(
      teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234'),
    ).rejects.toThrow(/cluster denied/)
    const plain = {
      send: async () => {
        throw 'describe denied'
      },
    }
    await expect(
      teardownClone(plain as unknown as RDSClient, 'quiver-sanitize-20261028-abcd1234'),
    ).rejects.toBe('describe denied')
  })

  it('never touches a non-sanitize, prod-named or test-named cluster even if tagged and expired (BH121-8)', async () => {
    resetRds(rds)
    const past = '2020-01-01T00:00:00Z'
    const protectedClusters = [
      cluster('quiver-prod-aurora', past),
      cluster('quiver-test-aurora', past),
      cluster('quiver-sanitize-prod-copy', past),
      cluster('quiver-sanitize-test-copy', past),
      cluster('other-team-db', past),
    ]
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: protectedClusters })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    expect(await reapExpiredClones(new RDSClient({}), now)).toEqual([])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
    expect(rds.commandCalls(DeleteDBInstanceCommand)).toHaveLength(0)
  })

  it('deletes a clone whose ttl is not a date once the clone is old enough', async () => {
    resetRds(rds)
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        cluster('quiver-sanitize-20261028-abcd1234', 'not-a-date', true, '2026-10-28T11:00:00Z'),
      ],
    })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const lines: Record<string, unknown>[] = []
    expect(
      await reapExpiredClones(new RDSClient({}), now, {
        audit: {
          write: async (_stream, line) => {
            lines.push(line)
          },
        },
        passId: 'pass-1',
      }),
    ).toEqual(['quiver-sanitize-20261028-abcd1234'])
    expect(lines[0]).toMatchObject({ event: 'reap.delete', reason: 'task-missing' })
    const deleted = rds.commandCalls(DeleteDBClusterCommand)[0]?.args[0].input
    expect(deleted?.SkipFinalSnapshot).toBe(true)
    expect(deleted?.DeleteAutomatedBackups).toBe(true)
    const instance = rds.commandCalls(DeleteDBInstanceCommand)[0]?.args[0].input
    expect(instance?.SkipFinalSnapshot).toBe(true)
  })

  it('fails the run when teardown of an expired clone fails, so the schedule shows the error (BH121-8)', async () => {
    resetRds(rds)
    const expired = cluster(
      'quiver-sanitize-20261028-abcd1234',
      '2026-10-28T10:00:00Z',
      true,
      '2026-10-28T10:00:00Z',
    )
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [expired] })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).rejects(new Error('cluster denied'))
    await expect(reapExpiredClones(new RDSClient({}), now)).rejects.toThrow(/reap pass failed/)
    resetRds(rds)
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-dddddddd',
          Status: 'available',
          TagList: [{ Key: 'quiver:sanitize-clone', Value: 'true' }],
          DBClusterMembers: [{ DBInstanceIdentifier: 'quiver-sanitize-20261028-dddddddd-1' }],
        },
      ],
    })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const lines: Record<string, unknown>[] = []
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        config: { ...LEASE, renewMs: 1 },
        audit: { write: async (_stream, line) => void lines.push(line) },
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(lines[0]).toMatchObject({ event: 'reap.delete' })
  })

  it('keeps a clone whose run task is still running', async () => {
    resetRds(rds)
    const live = cluster(
      'quiver-sanitize-20261028-abcd1234',
      '2026-10-28T10:00:00Z',
      true,
      '2026-10-28T10:00:00Z',
    )
    live.TagList = [...(live.TagList ?? []), { Key: 'quiver:run-id', Value: '20261028-abcd1234' }]
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [live] })
    expect(
      await reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:aws:ecs:us-east-2:000000000000:task/sanitize/abc',
            family: 'quiver-sanitize',
            lastStatus: 'RUNNING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
      }),
    ).toEqual([])
  })

  it('stops the run task when a clone with no create time is at the hard cap', async () => {
    resetRds(rds)
    const stopped: string[] = []
    const lines: Record<string, unknown>[] = []
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
          Status: 'available',
          TagList: [
            { Key: 'quiver:sanitize-clone', Value: 'true' },
            { Key: 'quiver:run-id', Value: '20261028-abcd1234' },
          ],
          DBClusterMembers: [{ DBInstanceIdentifier: 'quiver-sanitize-20261028-abcd1234-1' }],
        },
      ],
    })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:aws:ecs:us-east-2:000000000000:task/sanitize/abc',
            family: 'quiver-sanitize',
            lastStatus: 'RUNNING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
        stopTask: async (arn) => void stopped.push(arn),
        audit: { write: async (_stream, line) => void lines.push(line) },
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(stopped).toEqual(['arn:aws:ecs:us-east-2:000000000000:task/sanitize/abc'])
    expect(lines[0]).toMatchObject({ event: 'task-stop' })
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(1)
  })

  it('does not log a healthy pass when the task lookup failed', async () => {
    resetRds(rds)
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [] })
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    await expect(reapExpiredClones(new RDSClient({}), now, { tasks: 'failed' })).rejects.toThrow(
      /reap pass failed/,
    )
    expect(spy.mock.calls.some((call) => call[0] === 'reap pass ok')).toBe(false)
    spy.mockRestore()
  })

  it('alarms on a recovery point and still deletes a clone past the hard cap', async () => {
    resetRds(rds)
    const young = {
      ...cluster('quiver-sanitize-20261028-bbbbbbbb', '2026-10-28T18:00:00Z'),
      DBClusterArn: 'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-20261028-bbbbbbbb',
    }
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [young] })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const spy = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    await expect(
      reapExpiredClones(new RDSClient({}), now, { recoveryPoints: async () => 1 }),
    ).rejects.toThrow(/reap pass failed/)
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
    expect(spy.mock.calls.some((call) => call[0] === 'clone recovery point')).toBe(true)
    expect(spy.mock.calls.some((call) => call[0] === 'reap pass ok')).toBe(false)
    spy.mockRestore()
    resetRds(rds)
    const hard = {
      ...cluster('quiver-sanitize-20261028-hard0001', '2026-10-28T10:00:00Z'),
      ClusterCreateTime: undefined,
      DBClusterArn: 'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-20261028-hard0001',
      TagList: [
        { Key: 'quiver:sanitize-clone', Value: 'true' },
        { Key: 'quiver:run-id', Value: '20261028-hard0001' },
      ],
    }
    rds.on(DescribeDBClustersCommand).callsFake((input) => {
      if (!input.DBClusterIdentifier) return { DBClusters: [hard] }
      return { DBClusters: [hard] }
    })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const stopped: string[] = []
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          {
            runId: '20261028-hard0001',
            taskArn: 'arn:task/hard',
            family: 'quiver-sanitize',
            lastStatus: 'RUNNING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
        stopTask: async (taskArn) => {
          stopped.push(taskArn)
        },
        recoveryPoints: async () => 'failed',
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(stopped).toEqual(['arn:task/hard'])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(1)
  })

  it('fails closed when a describe, a stop, or an audit write fails', async () => {
    resetRds(rds)
    rds.on(DescribeDBInstancesCommand).callsFake((input) => {
      if (input.DBInstanceIdentifier === 'dated') {
        return { DBInstances: [{ InstanceCreateTime: new Date('2026-10-28T11:00:00Z') }] }
      }
      if (input.DBInstanceIdentifier === 'blank') return {}
      throw new Error('describe failed')
    })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const tagged = (id: string, extra: Partial<DBCluster> = {}): DBCluster => ({
      DBClusterIdentifier: id,
      Status: 'available',
      ClusterCreateTime: new Date('2026-10-28T10:00:00Z'),
      TagList: [
        { Key: 'quiver:sanitize-clone', Value: 'true' },
        { Key: 'quiver:ttl', Value: '2026-10-28T10:00:00Z' },
      ],
      DBClusterMembers: [{ DBInstanceIdentifier: `${id}-1` }],
      ...extra,
    })
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        {},
        tagged('quiver-sanitize-20261028-prot0001', { DeletionProtection: true }),
        tagged('quiver-sanitize-20261028-nomember1', { DBClusterMembers: [] }),
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-notags001',
          Status: 'available',
          ClusterCreateTime: new Date('2026-10-28T11:50:00Z'),
          DBClusterArn:
            'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-20261028-notags001',
          DBClusterMembers: [{ DBInstanceIdentifier: 'notags' }],
        },
        tagged('quiver-sanitize-20261028-dated0001', {
          DBClusterArn:
            'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-20261028-dated0001',
          DBClusterMembers: [{ DBInstanceIdentifier: 'dated' }],
        }),
        tagged('quiver-sanitize-20261028-blank0001', {
          DBClusterMembers: [{ DBInstanceIdentifier: 'blank' }],
        }),
        tagged('quiver-sanitize-20261028-noarn0001'),
        tagged('quiver-sanitize-20261028-hard0001', {
          ClusterCreateTime: undefined,
          DBClusterArn:
            'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-20261028-hard0001',
          TagList: [
            { Key: 'quiver:sanitize-clone', Value: 'true' },
            { Key: 'quiver:run-id', Value: '20261028-hard0001' },
          ],
        }),
      ],
    })
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        recoveryPoints: async () => 0,
        tasks: [
          {
            runId: '20261028-hard0001',
            taskArn: 'arn:aws:ecs:us-east-2:000000000000:task/sanitize/hard',
            family: 'quiver-sanitize',
            lastStatus: 'RUNNING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
        stopTask: async () => {
          throw new Error('stop failed')
        },
        audit: {
          write: async () => {
            throw new Error('audit failed')
          },
        },
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(rds.commandCalls(DeleteDBClusterCommand).length).toBeGreaterThan(0)
  })

  it('keeps a running clone when the tag list was not read', async () => {
    resetRds(rds)
    const live = cluster('quiver-sanitize-20261028-abcd1234', '2026-10-28T10:00:00Z')
    delete live.TagList
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [live] })
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:aws:ecs:us-east-2:000000000000:task/sanitize/abc',
            family: 'quiver-sanitize',
            lastStatus: 'RUNNING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
  })

  it('keeps reaping after one delete fails and fails the pass', async () => {
    resetRds(rds)
    const first = cluster(
      'quiver-sanitize-20261028-aaaa1111',
      '2026-10-28T10:00:00Z',
      true,
      '2026-10-28T10:00:00Z',
    )
    const second = cluster(
      'quiver-sanitize-20261028-bbbb2222',
      '2026-10-28T10:00:00Z',
      true,
      '2026-10-28T10:00:00Z',
    )
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [first, second] })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).rejectsOnce(new Error('cluster denied')).resolves({})
    const lines: Record<string, unknown>[] = []
    const logged: string[] = []
    const spy = vi.spyOn(log, 'logInfo').mockImplementation((message) => {
      logged.push(message)
    })
    try {
      await expect(
        reapExpiredClones(new RDSClient({}), now, {
          audit: { write: async (_stream, line) => void lines.push(line) },
        }),
      ).rejects.toThrow(/reap pass failed/)
      expect(lines.some((line) => line.reason === 'delete-failed')).toBe(true)
      expect(
        lines.some((line) => line.event === 'reap.delete' && line.reason === 'task-missing'),
      ).toBe(true)
      expect(logged).toContain('reap pass failed')
      expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(2)
    } finally {
      spy.mockRestore()
    }
  })

  it('logs reap pass failed when the cluster list fails', async () => {
    resetRds(rds)
    rds.on(DescribeDBClustersCommand).rejects(new Error('list denied'))
    const logged: string[] = []
    const spy = vi.spyOn(log, 'logInfo').mockImplementation((message) => {
      logged.push(message)
    })
    try {
      await expect(reapExpiredClones(new RDSClient({}), now)).rejects.toThrow(/reap pass failed/)
      expect(logged).toContain('reap pass failed')
    } finally {
      spy.mockRestore()
    }
  })
})
