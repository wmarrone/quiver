import {
  CreateDBInstanceCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RDSClient,
  RestoreDBClusterToPointInTimeCommand,
} from '@aws-sdk/client-rds'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import {
  CopyOnWriteUnavailableError,
  isolateCluster,
  sourceClusterFromEnv,
} from './cloneCluster.js'

function sourceWriter() {
  return {
    DBClusters: [
      {
        DBClusterMembers: [{ DBInstanceIdentifier: 'quiver-prod-aurora-1', IsClusterWriter: true }],
      },
    ],
  }
}

function writerInstance(id: string | undefined) {
  if (id === 'quiver-prod-aurora-1') {
    return { DBInstances: [{ DBInstanceClass: 'db.r6g.large', DBInstanceStatus: 'available' }] }
  }
  return { DBInstances: [{ DBInstanceStatus: 'available' }] }
}

describe('isolateCluster', () => {
  it('accepts only the prod cluster name from the environment', () => {
    const previous = process.env.SANITIZE_SOURCE_CLUSTER_ID
    delete process.env.SANITIZE_SOURCE_CLUSTER_ID
    try {
      expect(sourceClusterFromEnv()).toBe('quiver-prod-aurora')
    } finally {
      if (previous === undefined) delete process.env.SANITIZE_SOURCE_CLUSTER_ID
      else process.env.SANITIZE_SOURCE_CLUSTER_ID = previous
    }
    expect(sourceClusterFromEnv('')).toBe('quiver-prod-aurora')
    expect(sourceClusterFromEnv('quiver-prod-aurora')).toBe('quiver-prod-aurora')
    expect(() => sourceClusterFromEnv('quiver-test-aurora')).toThrow(/quiver-prod-aurora/)
  })

  it('copies whichever source writer class it reads', async () => {
    for (const instanceClass of ['db.r6g.large', 'db.t4g.medium']) {
      rds.reset()
      rds.on(DescribeDBClustersCommand).callsFake((request) => {
        if (!request.DBClusterIdentifier) return { DBClusters: [] }
        if (request.DBClusterIdentifier === 'quiver-prod-aurora') return sourceWriter()
        return { DBClusters: [{ Status: 'available' }] }
      })
      rds
        .on(DescribeDBInstancesCommand)
        .callsFake((request) =>
          request.DBInstanceIdentifier === 'quiver-prod-aurora-1'
            ? { DBInstances: [{ DBInstanceClass: instanceClass, DBInstanceStatus: 'available' }] }
            : { DBInstances: [{ DBInstanceStatus: 'available' }] },
        )
      rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
      rds.on(CreateDBInstanceCommand).resolves({})
      await isolateCluster(input)
      const created = rds.commandCalls(CreateDBInstanceCommand).at(-1)?.args[0].input
      expect(created?.DBInstanceClass).toBe(instanceClass)
    }
  })

  const rds = mockClient(RDSClient)

  const input = {
    rds: new RDSClient({}),
    runId: '20261028-abcd1234',
    asOf: new Date('2026-10-28T12:00:00Z'),
    securityGroupId: 'sg-1',
    subnetGroupName: 'quiver-prod-aurora',
    sleep: async () => undefined,
  }

  it('refuses when any sanitize cluster exists, names it, and calls no restore (Q2)', async () => {
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [{ DBClusterIdentifier: 'quiver-sanitize-20261027-0000aaaa' }],
    })
    await expect(isolateCluster(input)).rejects.toThrow(
      /quiver-sanitize-20261027-0000aaaa still exists.*30 minutes/,
    )
    expect(rds.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(0)
  })

  it('does not count clusters that are not sanitize clones', async () => {
    rds.reset()
    rds.on(DescribeDBClustersCommand).callsFake((request) => {
      if (!request.DBClusterIdentifier) {
        return { DBClusters: [{ DBClusterIdentifier: 'quiver-prod-aurora' }, {}] }
      }
      if (request.DBClusterIdentifier === 'quiver-prod-aurora') return sourceWriter()
      return { DBClusters: [{ Status: 'available' }] }
    })
    rds
      .on(DescribeDBInstancesCommand)
      .callsFake((request) => writerInstance(request.DBInstanceIdentifier))
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    const isolated = await isolateCluster(input)
    expect(isolated.clusterId).toBe('quiver-sanitize-20261028-abcd1234')
    const created = rds.commandCalls(CreateDBInstanceCommand)[0]?.args[0].input
    expect(created?.PubliclyAccessible).toBe(false)
    expect(created?.DBInstanceClass).toBe('db.r6g.large')
    expect(created?.DBParameterGroupName).toBe('quiver-sanitize-instance')
    expect(created?.EnablePerformanceInsights).toBe(false)
    expect(created?.MonitoringInterval).toBe(0)
    const restored = rds.commandCalls(RestoreDBClusterToPointInTimeCommand)[0]?.args[0].input
    expect(restored?.DBClusterParameterGroupName).toBe('quiver-sanitize-cluster')
    expect(restored?.BackupRetentionPeriod).toBe(1)
    expect(restored?.CopyTagsToSnapshot).toBe(false)
  })

  it('stops with a named error when copy-on-write is unavailable and makes no snapshot call (B5)', async () => {
    for (const name of ['InvalidDBClusterStateFault', 'InsufficientDBClusterCapacityFault']) {
      rds.reset()
      rds
        .on(DescribeDBClustersCommand)
        .callsFake((request) =>
          request.DBClusterIdentifier === 'quiver-prod-aurora'
            ? sourceWriter()
            : { DBClusters: [] },
        )
      rds
        .on(DescribeDBInstancesCommand)
        .callsFake((request) => writerInstance(request.DBInstanceIdentifier))
      const unavailable = new Error('unavailable')
      unavailable.name = name
      rds.on(RestoreDBClusterToPointInTimeCommand).rejects(unavailable)
      const clusters: string[] = []
      await expect(
        isolateCluster({ ...input, onCluster: (id) => clusters.push(id) }),
      ).rejects.toBeInstanceOf(CopyOnWriteUnavailableError)
      expect(clusters).toEqual(['quiver-sanitize-20261028-abcd1234'])
      expect(rds.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(1)
      expect(rds.commandCalls(CreateDBInstanceCommand)).toHaveLength(0)
      const sent = rds.calls().map((call) => call.args[0].constructor.name)
      expect(sent.some((command) => command.includes('Snapshot'))).toBe(false)
    }
    expect(new CopyOnWriteUnavailableError().name).toBe('CopyOnWriteUnavailableError')
  })

  it('waits out a slow clone and fails when it never becomes available', async () => {
    rds.reset()
    let listed = 0
    rds.on(DescribeDBClustersCommand).callsFake((request) => {
      if (request.DBClusterIdentifier === 'quiver-prod-aurora') return sourceWriter()
      if (!request.DBClusterIdentifier) {
        listed += 1
        return listed === 1
          ? { Marker: 'next' }
          : { DBClusters: [{ DBClusterIdentifier: undefined }] }
      }
      return { DBClusters: [{ Status: 'creating' }] }
    })
    rds
      .on(DescribeDBInstancesCommand)
      .callsFake((request) =>
        request.DBInstanceIdentifier === 'quiver-prod-aurora-1'
          ? writerInstance(request.DBInstanceIdentifier)
          : { DBInstances: [{ DBInstanceStatus: 'creating' }] },
      )
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    await expect(isolateCluster(input)).rejects.toThrow(/did not become available/)
  })

  it('keeps polling a creating clone for 30 minutes', async () => {
    rds.reset()
    let statusChecks = 0
    rds.on(DescribeDBClustersCommand).callsFake((input) => {
      if (input.DBClusterIdentifier === 'quiver-prod-aurora') return sourceWriter()
      if (!input.DBClusterIdentifier) return { DBClusters: [] }
      statusChecks += 1
      if (statusChecks < 61) return { DBClusters: [{ Status: 'creating' }] }
      return {
        DBClusters: [
          { Status: 'available', DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234' },
        ],
      }
    })
    rds
      .on(DescribeDBInstancesCommand)
      .callsFake((request) =>
        request.DBInstanceIdentifier === 'quiver-prod-aurora-1'
          ? writerInstance(request.DBInstanceIdentifier)
          : { DBInstances: [{ DBInstanceStatus: 'available' }] },
      )
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    let sleeps = 0
    await isolateCluster({
      ...input,
      sleep: async (ms) => {
        expect(ms).toBe(10_000)
        sleeps += 1
      },
    })
    expect(statusChecks).toBe(61)
    expect(sleeps).toBe(60)
  })

  it('passes access denied and throttling through unchanged', async () => {
    rds.reset()
    rds
      .on(DescribeDBClustersCommand)
      .callsFake((request) =>
        request.DBClusterIdentifier === 'quiver-prod-aurora' ? sourceWriter() : { DBClusters: [] },
      )
    rds
      .on(DescribeDBInstancesCommand)
      .callsFake((request) => writerInstance(request.DBInstanceIdentifier))
    const denied = new Error('denied')
    denied.name = 'AccessDeniedException'
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(denied)
    await expect(isolateCluster(input)).rejects.toMatchObject({ name: 'AccessDeniedException' })
    rds.reset()
    rds
      .on(DescribeDBClustersCommand)
      .callsFake((request) =>
        request.DBClusterIdentifier === 'quiver-prod-aurora' ? sourceWriter() : { DBClusters: [] },
      )
    rds
      .on(DescribeDBInstancesCommand)
      .callsFake((request) => writerInstance(request.DBInstanceIdentifier))
    const throttled = new Error('slow')
    throttled.name = 'ThrottlingException'
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(throttled)
    await expect(isolateCluster(input)).rejects.toMatchObject({ name: 'ThrottlingException' })
  })

  it('fails closed when the source writer class cannot be read', async () => {
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [] })
    await expect(isolateCluster(input)).rejects.toThrow(/source writer is unreadable/)
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [
        {
          DBClusterMembers: [
            { DBInstanceIdentifier: 'quiver-prod-aurora-1', IsClusterWriter: true },
            { DBInstanceIdentifier: 'quiver-prod-aurora-2', IsClusterWriter: true },
          ],
        },
      ],
    })
    await expect(isolateCluster(input)).rejects.toThrow(/source writer is unreadable/)
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves(sourceWriter())
    rds
      .on(DescribeDBInstancesCommand)
      .resolves({ DBInstances: [{ DBInstanceClass: 'db.serverless' }] })
    await expect(isolateCluster(input)).rejects.toThrow(/source writer class is unreadable/)
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves(sourceWriter())
    rds.on(DescribeDBInstancesCommand).resolves({ DBInstances: [{}] })
    await expect(isolateCluster(input)).rejects.toThrow(/source writer class is unreadable/)
  })
})
