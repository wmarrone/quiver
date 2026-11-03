import {
  DeleteDBClusterCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RDSClient,
  type DBCluster,
} from '@aws-sdk/client-rds'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import { reapExpiredClones } from './reaper.js'
import type { TaskView } from './taskMatch.js'

const now = new Date('2026-10-28T12:00:00Z')
const RUN = '20261028-abcd1234'

function clone(status: string, created: string | null): DBCluster {
  return {
    DBClusterIdentifier: `quiver-sanitize-${RUN}`,
    Status: status,
    ...(created === null ? {} : { ClusterCreateTime: new Date(created) }),
    TagList: [
      { Key: 'quiver:sanitize-clone', Value: 'true' },
      { Key: 'quiver:ttl', Value: '2026-10-28T18:00:00Z' },
      { Key: 'quiver:run-id', Value: RUN },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: `quiver-sanitize-${RUN}-1` }],
  }
}

function task(createdAt: number | null, arn = 'arn-1'): TaskView {
  return {
    runId: RUN,
    taskArn: arn,
    family: 'quiver-sanitize',
    lastStatus: 'RUNNING',
    stoppedAt: null,
    stoppingAt: null,
    createdAt,
  }
}

describe('reaper duplicate run id (QVR-151 R13)', () => {
  const rds = mockClient(RDSClient)

  function listed(cluster: DBCluster): void {
    rds.reset()
    rds.on(DescribeDBInstancesCommand).resolves({ DBInstances: [] })
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [cluster] })
    rds.on(DeleteDBClusterCommand).resolves({})
  }

  it('faults a task created after the clone and does not treat it as live', async () => {
    listed(clone('available', '2026-10-28T11:50:00Z'))
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [task(Date.parse('2026-10-28T11:55:00Z'))],
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
  })

  it('faults a null clone create time: creating skips, available stops every match and deletes', async () => {
    listed(clone('creating', null))
    const stopped: string[] = []
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [task(now.getTime(), 'arn-a'), task(now.getTime(), 'arn-b')],
        stopTask: async (arn) => {
          stopped.push(arn)
        },
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
    expect(stopped).toEqual([])

    listed(clone('available', null))
    stopped.length = 0
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          task(now.getTime(), 'arn-a'),
          { ...task(now.getTime(), 'arn-b'), lastStatus: 'STOPPED' },
        ],
        stopTask: async (arn) => {
          stopped.push(arn)
        },
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(stopped).toEqual(['arn-a'])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(1)
  })

  it('logs an untagged clone and a clone whose tag is not true, and not a prod name', async () => {
    const info = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    rds.reset()
    rds.on(DescribeDBInstancesCommand).resolves({ DBInstances: [] })
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-eeeeeeee',
          Status: 'available',
          TagList: [{ Key: 'quiver:ttl', Value: '2026-10-28T10:00:00Z' }],
        },
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-ffffffff',
          Status: 'available',
          TagList: [{ Key: 'quiver:sanitize-clone', Value: 'false' }],
        },
        {
          DBClusterIdentifier: 'quiver-sanitize-prod-copy',
          Status: 'available',
          TagList: [],
        },
      ],
    })
    await reapExpiredClones(new RDSClient({}), now, { tasks: [] })
    const lines = info.mock.calls.filter((call) => call[0] === 'reap untagged clone')
    expect(lines.map((call) => call[1])).toEqual([
      { cloneId: 'quiver-sanitize-20261028-eeeeeeee' },
      { cloneId: 'quiver-sanitize-20261028-ffffffff' },
    ])
    info.mockRestore()
  })

  it('does not delete a duplicate until the hard cap, then stops every matching task', async () => {
    const stopped: string[] = []
    const stop = async (arn: string) => {
      stopped.push(arn)
    }
    listed(clone('available', '2026-10-28T11:50:00Z'))
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [task(now.getTime(), 'arn-a'), task(now.getTime(), 'arn-b')],
        stopTask: stop,
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(stopped).toEqual([])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)

    listed(clone('available', '2026-10-28T11:14:00Z'))
    stopped.length = 0
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [task(Date.parse('2026-10-28T11:20:00Z'), 'arn-late')],
        stopTask: stop,
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)

    listed(clone('available', '2026-10-28T11:50:00Z'))
    stopped.length = 0
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          { ...task(Date.parse('2026-10-28T11:40:00Z'), 'arn-real'), lastStatus: 'STOPPED' },
          task(Date.parse('2026-10-28T11:55:00Z'), 'arn-decoy'),
        ],
        stopTask: stop,
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(stopped).toEqual([])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)

    listed(clone('available', '2026-10-27T11:00:00Z'))
    stopped.length = 0
    await expect(
      reapExpiredClones(new RDSClient({}), now, {
        tasks: [
          task(Date.parse('2026-10-27T11:05:00Z'), 'arn-a'),
          task(Date.parse('2026-10-27T11:06:00Z'), 'arn-b'),
        ],
        stopTask: stop,
      }),
    ).rejects.toThrow(/reap pass failed/)
    expect(stopped).toEqual(['arn-a', 'arn-b'])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(1)
  })
})
