import {
  CreateDBInstanceCommand,
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClusterSnapshotsCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RDSClient,
  RestoreDBClusterFromSnapshotCommand,
  RestoreDBClusterToPointInTimeCommand,
} from '@aws-sdk/client-rds'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import { isolateCluster, sourceClusterFromEnv } from './cloneCluster.js'

function stateFault(): Error {
  const error = new Error('point in time unavailable')
  error.name = 'InvalidDBClusterStateFault'
  return error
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

  const rds = mockClient(RDSClient)

  it('falls back to the latest snapshot and refuses a 16th clone', async () => {
    rds.reset()
    const existing = Array.from({ length: 15 }, (_item, index) => ({
      DBClusterIdentifier: `quiver-sanitize-20261028-${index.toString(16).padStart(8, '0')}`,
    }))
    rds.on(DescribeDBClustersCommand).resolvesOnce({ DBClusters: existing })
    await expect(
      isolateCluster({
        rds: new RDSClient({}),
        runId: '20261028-abcd1234',
        asOf: new Date('2026-10-28T12:00:00Z'),
        securityGroupId: 'sg-1',
        subnetGroupName: 'quiver-prod-aurora',
        sleep: async () => undefined,
      }),
    ).rejects.toThrow(/16th/)
    rds.reset()
    let described = 0
    rds.on(DescribeDBClustersCommand).callsFake(() => {
      described += 1
      if (described === 1) return { DBClusters: [] }
      return {
        DBClusters: [
          { Status: 'available', DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234' },
        ],
      }
    })
    rds
      .on(DescribeDBInstancesCommand)
      .resolves({ DBInstances: [{ DBInstanceStatus: 'available' }] })
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(stateFault())
    rds.on(DescribeDBClusterSnapshotsCommand).resolves({
      DBClusterSnapshots: [
        {
          DBClusterSnapshotIdentifier: 'snap-1',
          SnapshotCreateTime: new Date('2026-10-28T00:00:00Z'),
        },
      ],
    })
    rds.on(RestoreDBClusterFromSnapshotCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const isolated = await isolateCluster({
      rds: new RDSClient({}),
      runId: '20261028-abcd1234',
      asOf: new Date('2026-10-28T12:00:00Z'),
      securityGroupId: 'sg-1',
      subnetGroupName: 'quiver-prod-aurora',
      sleep: async () => undefined,
    })
    expect(isolated.kind).toBe('snapshot')
    expect(rds.commandCalls(RestoreDBClusterFromSnapshotCommand)[0]?.args[0].input.Engine).toBe(
      'aurora-mysql',
    )
    const created = rds.commandCalls(CreateDBInstanceCommand)[0]?.args[0].input
    expect(created?.PubliclyAccessible).toBe(false)
    expect(created?.DBInstanceClass).toBe('db.r6g.large')
    expect(created?.DBParameterGroupName).toBe('quiver-prod-aurora-instance')
    expect(
      rds.commandCalls(RestoreDBClusterFromSnapshotCommand)[0]?.args[0].input
        .DBClusterParameterGroupName,
    ).toBe('quiver-prod-aurora-cluster')
    expect(
      rds.commandCalls(RestoreDBClusterToPointInTimeCommand)[0]?.args[0].input
        .DBClusterParameterGroupName,
    ).toBe('quiver-prod-aurora-cluster')
  })

  it('waits out a slow clone, sorts snapshots, and tears down when both restores fail', async () => {
    rds.reset()
    let listed = 0
    rds.on(DescribeDBClustersCommand).callsFake((input) => {
      if (!input.DBClusterIdentifier) {
        listed += 1
        return listed === 1
          ? { Marker: 'next' }
          : { DBClusters: [{ DBClusterIdentifier: undefined }] }
      }
      return { DBClusters: [{ Status: 'creating' }] }
    })
    rds.on(DescribeDBInstancesCommand).resolves({ DBInstances: [{ DBInstanceStatus: 'creating' }] })
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const input = {
      rds: new RDSClient({}),
      runId: '20261028-abcd1234',
      asOf: new Date('2026-10-28T12:00:00Z'),
      securityGroupId: 'sg-1',
      subnetGroupName: 'quiver-prod-aurora',
      sleep: async () => undefined,
    }
    await expect(isolateCluster(input)).rejects.toThrow(/did not become available/)
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [{ Status: 'available' }] })
    rds
      .on(DescribeDBInstancesCommand)
      .resolves({ DBInstances: [{ DBInstanceStatus: 'available' }] })
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(stateFault())
    rds.on(DescribeDBClusterSnapshotsCommand).resolves({
      DBClusterSnapshots: [
        {
          DBClusterSnapshotIdentifier: 'old',
          SnapshotCreateTime: new Date('2026-01-01T00:00:00Z'),
        },
        {
          DBClusterSnapshotIdentifier: 'new',
          SnapshotCreateTime: new Date('2026-10-01T00:00:00Z'),
        },
        {},
      ],
    })
    rds.on(RestoreDBClusterFromSnapshotCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const isolated = await isolateCluster({ ...input, sleep: undefined })
    expect(isolated.kind).toBe('snapshot')
    expect(
      rds.commandCalls(RestoreDBClusterFromSnapshotCommand)[0]?.args[0].input.SnapshotIdentifier,
    ).toBe('new')
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [] })
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(stateFault())
    rds.on(DescribeDBClusterSnapshotsCommand).resolves({ DBClusterSnapshots: [] })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    await expect(isolateCluster(input)).rejects.toThrow(/no automated snapshot/)
  })

  it('keeps polling a creating clone for 30 minutes', async () => {
    rds.reset()
    let statusChecks = 0
    rds.on(DescribeDBClustersCommand).callsFake((input) => {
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
      .resolves({ DBInstances: [{ DBInstanceStatus: 'available' }] })
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    let sleeps = 0
    const isolated = await isolateCluster({
      rds: new RDSClient({}),
      runId: '20261028-abcd1234',
      asOf: new Date('2026-10-28T12:00:00Z'),
      securityGroupId: 'sg-1',
      subnetGroupName: 'quiver-prod-aurora',
      sleep: async (ms) => {
        expect(ms).toBe(10_000)
        sleeps += 1
      },
    })
    expect(isolated.kind).toBe('clone')
    expect(statusChecks).toBe(61)
    expect(sleeps).toBe(60)
  })

  it('does not fall back to a snapshot on access denied or throttling', async () => {
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [] })
    rds.on(DeleteDBClusterCommand).resolves({})
    rds.on(DeleteDBInstanceCommand).resolves({})
    const denied = new Error('denied')
    denied.name = 'AccessDeniedException'
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(denied)
    const input = {
      rds: new RDSClient({}),
      runId: '20261028-abcd1234',
      asOf: new Date('2026-10-28T12:00:00Z'),
      securityGroupId: 'sg-1',
      subnetGroupName: 'quiver-prod-aurora',
      sleep: async () => undefined,
    }
    await expect(isolateCluster(input)).rejects.toMatchObject({ name: 'AccessDeniedException' })
    expect(rds.commandCalls(RestoreDBClusterFromSnapshotCommand)).toHaveLength(0)
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [] })
    const throttled = new Error('slow')
    throttled.name = 'ThrottlingException'
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(throttled)
    await expect(isolateCluster(input)).rejects.toMatchObject({ name: 'ThrottlingException' })
    expect(rds.commandCalls(RestoreDBClusterFromSnapshotCommand)).toHaveLength(0)
  })
})
