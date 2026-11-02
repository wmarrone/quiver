import {
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClustersCommand,
  RDSClient,
  type DBCluster,
} from '@aws-sdk/client-rds'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import { isExpiredClone, reapExpiredClones } from './reaper.js'
import { teardownClone } from './teardown.js'

const now = new Date('2026-10-28T12:00:00Z')

function cluster(id: string, ttl: string, tag = true): DBCluster {
  return {
    DBClusterIdentifier: id,
    TagList: [
      ...(tag ? [{ Key: 'quiver:sanitize-clone', Value: 'true' }] : []),
      { Key: 'quiver:ttl', Value: ttl },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: `${id}-1` }],
  }
}

describe('reaper (QVR-19-AC18)', () => {
  const rds = mockClient(RDSClient)

  it('deletes a sanitize clone whose ttl is past and leaves the others', async () => {
    rds.reset()
    const expired = cluster('quiver-sanitize-20261028-abcd1234', '2026-10-28T10:00:00Z')
    const fresh = cluster('quiver-sanitize-20261028-bbbbbbbb', '2026-10-28T18:00:00Z')
    const untagged = cluster('quiver-sanitize-20261028-cccccccc', '2026-10-28T10:00:00Z', false)
    expect(isExpiredClone(cluster('quiver-prod-aurora', '2020-01-01T00:00:00Z'), now)).toBe(false)
    expect(isExpiredClone({ DBClusterIdentifier: 'aurora' }, now)).toBe(false)
    expect(
      isExpiredClone(
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
          TagList: [{ Key: 'quiver:sanitize-clone', Value: 'true' }],
        },
        now,
      ),
    ).toBe(false)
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
    rds.reset()
    rds.on(DescribeDBClustersCommand).rejects({ name: 'DBClusterNotFoundFault' })
    await teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234')
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
    rds.reset()
    rds
      .on(DescribeDBClustersCommand)
      .resolves({ DBClusters: [{ DBClusterMembers: [{ DBInstanceIdentifier: 'i' }] }] })
    rds.on(DeleteDBInstanceCommand).rejects(new Error('instance denied'))
    await expect(
      teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234'),
    ).rejects.toThrow(/instance denied/)
    rds.reset()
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
    rds.reset()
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

  it('does not delete a clone with a malformed ttl', async () => {
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({
      DBClusters: [cluster('quiver-sanitize-20261028-abcd1234', 'not-a-date')],
    })
    expect(await reapExpiredClones(new RDSClient({}), now)).toEqual([])
    expect(rds.commandCalls(DeleteDBClusterCommand)).toHaveLength(0)
  })

  it('fails the run when teardown of an expired clone fails, so the schedule shows the error (BH121-8)', async () => {
    rds.reset()
    const expired = cluster('quiver-sanitize-20261028-abcd1234', '2026-10-28T10:00:00Z')
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [expired] })
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).rejects(new Error('cluster denied'))
    await expect(reapExpiredClones(new RDSClient({}), now)).rejects.toThrow(/cluster denied/)
  })
})
