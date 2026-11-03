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
import { reapExpiredClones } from './reaper.js'

const now = new Date('2026-10-28T12:00:00Z')

function cluster(id: string): DBCluster {
  return {
    DBClusterIdentifier: id,
    Status: 'available',
    ClusterCreateTime: new Date('2026-10-27T12:00:00Z'),
    TagList: [
      { Key: 'quiver:sanitize-clone', Value: 'true' },
      { Key: 'quiver:ttl', Value: '2099-01-01T00:00:00Z' },
      { Key: 'quiver:run-id', Value: '20261027-hard0001' },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: `${id}-1` }],
  }
}

function resetRds(rds: AwsClientStub<RDSClient>): void {
  rds.reset()
  rds.on(DescribeDBInstancesCommand).resolves({ DBInstances: [] })
}

describe('reaper stop failure', () => {
  const rds = mockClient(RDSClient)

  it('still deletes the clone when StopTask fails at the hard cap', async () => {
    resetRds(rds)
    const id = 'quiver-sanitize-20261027-hard0001'
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [cluster(id)] })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    const logged: string[] = []
    const spy = vi.spyOn(log, 'logInfo').mockImplementation((message) => {
      logged.push(message)
    })
    try {
      await expect(
        reapExpiredClones(new RDSClient({}), now, {
          tasks: [
            {
              runId: '20261027-hard0001',
              taskArn: 'arn:aws:ecs:us-east-2:000000000000:task/sanitize/hard',
              family: 'quiver-sanitize',
              lastStatus: 'RUNNING',
              stoppedAt: null,
              stoppingAt: null,
            },
          ],
          stopTask: async () => {
            throw new Error('stop denied')
          },
        }),
      ).rejects.toThrow(/reap pass failed/)
      expect(logged).toContain('reap pass failed')
      const deleted = rds.commandCalls(DeleteDBClusterCommand)[0]?.args[0].input
      expect(deleted?.DBClusterIdentifier).toBe(id)
      expect(deleted?.SkipFinalSnapshot).toBe(true)
      expect(deleted?.DeleteAutomatedBackups).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })
})
