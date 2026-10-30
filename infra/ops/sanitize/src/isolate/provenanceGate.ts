import type { DBCluster } from '@aws-sdk/client-rds'

export interface ProvenanceInput {
  cluster: DBCluster
  runId: string
}

export interface ProvenanceOk {
  clusterId: string
  endpoint: string
  instanceId: string
}

function tagValue(cluster: DBCluster, key: string): string | undefined {
  return cluster.TagList?.find((item) => item.Key === key)?.Value
}

function assertIdentifier(id: string): void {
  if (id.includes('prod') || id.includes('test') || !/^quiver-sanitize-[0-9a-f-]+$/.test(id)) {
    throw new Error('clone identifier is not a sanitize clone')
  }
}

function assertCloneGroup(cluster: DBCluster): void {
  const group = cluster.CloneGroupId
  if (group === undefined || group.length === 0) throw new Error('CloneGroupId is empty')
}

function assertTags(cluster: DBCluster, runId: string): void {
  if (tagValue(cluster, 'quiver:sanitize-clone') !== 'true') {
    throw new Error('clone is missing tag quiver:sanitize-clone')
  }
  if (tagValue(cluster, 'quiver:run-id') !== runId) {
    throw new Error('clone is missing tag quiver:run-id')
  }
}

/**
 * DescribeDBClusters gate. CloneGroupId is not an independent barrier: a source can share a
 * group. Identifier, tags, deletion protection and the single member are checked as well.
 * IAM: rds:DescribeDBClusters on cluster:* (read-only, R8.7). No Resource "*".
 */
export function checkProvenance(input: ProvenanceInput): ProvenanceOk {
  const id = input.cluster.DBClusterIdentifier ?? ''
  assertIdentifier(id)
  if (input.cluster.DeletionProtection !== false)
    throw new Error('DeletionProtection must be false')
  assertTags(input.cluster, input.runId)
  assertCloneGroup(input.cluster)
  const members = input.cluster.DBClusterMembers ?? []
  if (members.length !== 1) throw new Error('clone must have exactly one instance')
  const instanceId = members[0]?.DBInstanceIdentifier
  if (!instanceId) throw new Error('clone instance id is missing')
  const endpoint = input.cluster.Endpoint
  if (!endpoint) throw new Error('clone endpoint is missing')
  return { clusterId: id, endpoint, instanceId }
}
