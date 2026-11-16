import type { DBCluster, DBInstance } from '@aws-sdk/client-rds'
import { requireClassB } from '../badValues/classB.js'
import {
  SANITIZE_CLUSTER_PARAMETER_GROUP,
  SANITIZE_INSTANCE_PARAMETER_GROUP,
} from './cloneCluster.js'

export interface ProvenanceInput {
  cluster: DBCluster
  instance: DBInstance
  runId: string
  securityGroupId: string
  sourceKmsKeyId: string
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
  requireClassB('provenance')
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
  assertShortLived(input)
  return { clusterId: id, endpoint, instanceId }
}

const CLONE_TAG_KEYS = ['quiver:run-id', 'quiver:sanitize-clone', 'quiver:ttl']

/** The describe shape a short-lived clone must have. Tests and the fixture share it. */
export function describedSanitizeClone(runId: string): DBCluster {
  return {
    DBClusterIdentifier: `quiver-sanitize-${runId}`,
    CloneGroupId: 'group-1',
    DeletionProtection: false,
    Status: 'available',
    Endpoint: 'clone.example.rds.amazonaws.com',
    BackupRetentionPeriod: 1,
    CopyTagsToSnapshot: false,
    VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-1' }],
    EnabledCloudwatchLogsExports: [],
    KmsKeyId: 'source-key',
    DBClusterParameterGroup: SANITIZE_CLUSTER_PARAMETER_GROUP,
    TagList: [
      { Key: 'quiver:sanitize-clone', Value: 'true' },
      { Key: 'quiver:run-id', Value: runId },
      { Key: 'quiver:ttl', Value: '2026-10-28T12:30:00Z' },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: `quiver-sanitize-${runId}-1` }],
  }
}

/** Read-back of the short-lived shape. A missing field is a mismatch. */
function assertShortLived(input: ProvenanceInput): void {
  const cluster = input.cluster
  const instance = input.instance
  if (cluster.BackupRetentionPeriod !== 1) throw new Error('clone retention must be 1')
  if (cluster.CopyTagsToSnapshot !== false) throw new Error('clone must not copy tags to snapshots')
  const groups = (cluster.VpcSecurityGroups ?? []).map((group) => group.VpcSecurityGroupId)
  if (groups.length !== 1 || groups[0] !== input.securityGroupId) {
    throw new Error('clone security group must be the sanitize group')
  }
  if ((cluster.EnabledCloudwatchLogsExports ?? []).length > 0)
    throw new Error('clone must not export logs')
  if (cluster.ActivityStreamStatus === 'started')
    throw new Error('clone activity stream must be off')
  if (cluster.KmsKeyId !== input.sourceKmsKeyId) throw new Error('clone key must match the source')
  if (cluster.DBClusterParameterGroup !== SANITIZE_CLUSTER_PARAMETER_GROUP) {
    throw new Error('clone parameter group must be the sanitize group')
  }
  const parameterGroups = instance.DBParameterGroups ?? []
  const parameterName =
    parameterGroups.length === 1 ? parameterGroups[0]?.DBParameterGroupName : undefined
  if (parameterName !== SANITIZE_INSTANCE_PARAMETER_GROUP) {
    throw new Error('clone instance parameter group must be the sanitize group')
  }
  if (instance.PerformanceInsightsEnabled === true)
    throw new Error('clone performance insights must be off')
  if (instance.MonitoringInterval !== 0) throw new Error('clone monitoring interval must be 0')
  if (instance.PubliclyAccessible !== false) throw new Error('clone must not be public')
  const keys = (cluster.TagList ?? []).map((tag) => tag.Key).sort()
  if (keys.join(',') !== CLONE_TAG_KEYS.join(','))
    throw new Error('clone tag set must be the three quiver tags')
}
