import {
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClustersCommand,
  type RDSClient,
} from '@aws-sdk/client-rds'
import { logInfo } from '../log.js'

function errorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err)
    return String((err as { name: unknown }).name)
  return ''
}

function isMissing(err: unknown): boolean {
  const name = errorName(err)
  return name === 'DBClusterNotFoundFault' || name === 'DBInstanceNotFoundFault'
}

async function deleteInstance(rds: RDSClient, instanceId: string): Promise<void> {
  try {
    await rds.send(
      new DeleteDBInstanceCommand({ DBInstanceIdentifier: instanceId, SkipFinalSnapshot: true }),
    )
  } catch (err) {
    if (!isMissing(err)) throw err
  }
}

/**
 * Delete the instance, then the cluster. Idempotent when the clone is already gone.
 * IAM: rds:DeleteDBInstance and rds:DeleteDBCluster on quiver-sanitize-* with the resource tag.
 */
export async function teardownClone(rds: RDSClient, clusterId: string): Promise<void> {
  let members: { DBInstanceIdentifier?: string }[] = []
  try {
    const described = await rds.send(
      new DescribeDBClustersCommand({ DBClusterIdentifier: clusterId }),
    )
    members = described.DBClusters?.[0]?.DBClusterMembers ?? []
  } catch (err) {
    if (isMissing(err)) return
    throw err
  }
  for (const member of members) {
    if (member.DBInstanceIdentifier) await deleteInstance(rds, member.DBInstanceIdentifier)
  }
  try {
    await rds.send(
      new DeleteDBClusterCommand({
        DBClusterIdentifier: clusterId,
        SkipFinalSnapshot: true,
        DeleteAutomatedBackups: true,
      }),
    )
  } catch (err) {
    if (!isMissing(err)) throw err
  }
  logInfo('clone teardown requested', { clusterId })
}
