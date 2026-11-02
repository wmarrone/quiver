import {
  CreateDBInstanceCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RestoreDBClusterToPointInTimeCommand,
  type DBCluster,
  type RDSClient,
  type Tag,
} from '@aws-sdk/client-rds'
import { logSafeError } from '../log.js'
import { delay } from './clonePassword.js'

export const SOURCE_CLUSTER_ID = 'quiver-prod-aurora'

export function sourceClusterFromEnv(value = process.env.SANITIZE_SOURCE_CLUSTER_ID): string {
  if (value == null || value.length === 0) return SOURCE_CLUSTER_ID
  if (value !== SOURCE_CLUSTER_ID)
    throw new Error('SANITIZE_SOURCE_CLUSTER_ID must name quiver-prod-aurora')
  return value
}
/** Prod Aurora module names: `${name_prefix}-aurora-cluster` and `-aurora-instance`. */
export const SOURCE_CLUSTER_PARAMETER_GROUP = 'quiver-prod-aurora-cluster'
export const SOURCE_INSTANCE_PARAMETER_GROUP = 'quiver-prod-aurora-instance'
const INSTANCE_CLASS = 'db.r6g.large'

export function cloneTags(runId: string, ttl: string): Tag[] {
  return [
    { Key: 'quiver:sanitize-clone', Value: 'true' },
    { Key: 'quiver:run-id', Value: runId },
    { Key: 'quiver:ttl', Value: ttl },
  ]
}

export function ttlIso(asOf: Date): string {
  return new Date(asOf.getTime() + 2 * 60 * 60 * 1000).toISOString()
}

export async function listSanitizeClusters(rds: RDSClient): Promise<DBCluster[]> {
  const found: DBCluster[] = []
  let marker: string | undefined
  do {
    const page = await rds.send(new DescribeDBClustersCommand({ Marker: marker }))
    for (const cluster of page.DBClusters ?? []) {
      const id = cluster.DBClusterIdentifier ?? ''
      if (id.startsWith('quiver-sanitize-')) found.push(cluster)
    }
    marker = page.Marker
  } while (marker)
  return found
}

/**
 * One clone at a time. Any `quiver-sanitize-*` cluster blocks a new one, so a run never stacks on
 * a clone another run left behind. The reaper deletes an expired clone within the hour.
 */
async function assertNoSanitizeCluster(rds: RDSClient): Promise<void> {
  const existing = await listSanitizeClusters(rds)
  const blocking = existing[0]?.DBClusterIdentifier
  if (blocking) {
    throw new Error(
      `refusing to start: ${blocking} still exists. The reaper deletes an expired clone within the hour.`,
    )
  }
}

/** Copy-on-write was refused and there is no fallback. Named so the failure is not mistaken for a code bug. */
export class CopyOnWriteUnavailableError extends Error {
  override name = 'CopyOnWriteUnavailableError'
  constructor() {
    super('copy-on-write restore is unavailable and no snapshot fallback is enabled')
  }
}

const POINT_IN_TIME_UNAVAILABLE = new Set([
  'InvalidDBClusterStateFault',
  'InsufficientDBClusterCapacityFault',
])

function pointInTimeUnavailable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false
  return POINT_IN_TIME_UNAVAILABLE.has(String((error as { name: unknown }).name))
}

/** 180 polls of 10s is 30 minutes, inside the 2 hour clone TTL. */
const AVAILABILITY_POLLS = 180
const AVAILABILITY_POLL_MS = 10_000

async function waitAvailable(
  rds: RDSClient,
  clusterId: string,
  instanceId: string,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  for (let attempt = 0; attempt < AVAILABILITY_POLLS; attempt += 1) {
    const cluster = await rds.send(
      new DescribeDBClustersCommand({ DBClusterIdentifier: clusterId }),
    )
    const instance = await rds.send(
      new DescribeDBInstancesCommand({ DBInstanceIdentifier: instanceId }),
    )
    const clusterOk = cluster.DBClusters?.[0]?.Status === 'available'
    const instanceOk = instance.DBInstances?.[0]?.DBInstanceStatus === 'available'
    if (clusterOk && instanceOk) return
    if (attempt < AVAILABILITY_POLLS - 1) await sleep(AVAILABILITY_POLL_MS)
  }
  throw new Error('clone did not become available')
}

export interface IsolateInput {
  rds: RDSClient
  runId: string
  asOf: Date
  securityGroupId: string
  subnetGroupName: string
  sourceClusterId?: string
  sleep?: (ms: number) => Promise<void>
  onCluster?: (clusterId: string) => void
}

export interface IsolatedCluster {
  clusterId: string
  instanceId: string
}

function instanceIdFor(clusterId: string): string {
  return `${clusterId}-1`
}

async function restoreCopyOnWrite(
  input: IsolateInput,
  clusterId: string,
  tags: Tag[],
): Promise<void> {
  const source = input.sourceClusterId ?? sourceClusterFromEnv()
  await input.rds.send(
    new RestoreDBClusterToPointInTimeCommand({
      SourceDBClusterIdentifier: source,
      DBClusterIdentifier: clusterId,
      RestoreType: 'copy-on-write',
      UseLatestRestorableTime: true,
      DeletionProtection: false,
      VpcSecurityGroupIds: [input.securityGroupId],
      DBSubnetGroupName: input.subnetGroupName,
      DBClusterParameterGroupName: SOURCE_CLUSTER_PARAMETER_GROUP,
      Tags: tags,
    }),
  )
}

async function createInstance(
  input: IsolateInput,
  clusterId: string,
  instanceId: string,
  tags: Tag[],
): Promise<void> {
  await input.rds.send(
    new CreateDBInstanceCommand({
      DBInstanceIdentifier: instanceId,
      DBClusterIdentifier: clusterId,
      DBInstanceClass: INSTANCE_CLASS,
      Engine: 'aurora-mysql',
      DBParameterGroupName: SOURCE_INSTANCE_PARAMETER_GROUP,
      PubliclyAccessible: false,
      Tags: tags,
    }),
  )
}

/**
 * Copy-on-write restore from quiver-prod-aurora. One db.r6g.large, public access off. IAM:
 * RdsRestoreSource, RdsCreateInstance. KmsKeyId is not set; the clone keeps the source CMK
 * (kms:CreateGrant with kms:ViaService rds, no key id in code). If the restore is refused for a
 * state or capacity reason the run stops with a named error and makes no other restore call.
 */
export async function isolateCluster(input: IsolateInput): Promise<IsolatedCluster> {
  await assertNoSanitizeCluster(input.rds)
  const clusterId = `quiver-sanitize-${input.runId}`
  const instanceId = instanceIdFor(clusterId)
  const tags = cloneTags(input.runId, ttlIso(input.asOf))
  const sleep = input.sleep ?? delay
  input.onCluster?.(clusterId)
  try {
    await restoreCopyOnWrite(input, clusterId, tags)
  } catch (err) {
    if (!pointInTimeUnavailable(err)) throw err
    logSafeError('copy-on-write restore failed', err, { clusterId })
    throw new CopyOnWriteUnavailableError()
  }
  await createInstance(input, clusterId, instanceId, tags)
  await waitAvailable(input.rds, clusterId, instanceId, sleep)
  return { clusterId, instanceId }
}
