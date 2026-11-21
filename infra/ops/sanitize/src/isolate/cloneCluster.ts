import {
  CreateDBInstanceCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RestoreDBClusterToPointInTimeCommand,
  type DBCluster,
  type RDSClient,
  type Tag,
} from '@aws-sdk/client-rds'
import { logInfo, logSafeError } from '../log.js'
import { delay } from './clonePassword.js'
import { LEASE } from './leaseConfig.js'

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
export const SANITIZE_CLUSTER_PARAMETER_GROUP = 'quiver-sanitize-cluster'
export const SANITIZE_INSTANCE_PARAMETER_GROUP = 'quiver-sanitize-instance'

export function cloneTags(runId: string, ttl: string): Tag[] {
  return [
    { Key: 'quiver:sanitize-clone', Value: 'true' },
    { Key: 'quiver:run-id', Value: runId },
    { Key: 'quiver:ttl', Value: ttl },
  ]
}

export function ttlIso(asOf: Date, leaseMs: number = LEASE.leaseMs): string {
  return new Date(asOf.getTime() + leaseMs).toISOString()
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
 * a clone another run left behind. The reaper deletes an expired clone within 30 minutes.
 */
async function assertNoSanitizeCluster(rds: RDSClient): Promise<void> {
  const existing = await listSanitizeClusters(rds)
  const blocking = existing[0]?.DBClusterIdentifier
  if (blocking) {
    throw new Error(
      `refusing to start: ${blocking} still exists. The reaper deletes an expired clone within 30 minutes.`,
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
  /** Called when the restore and instance create calls have returned, before the availability wait. */
  onRestored?: (clusterId: string, arns: { clusterArn?: string; instanceArn?: string }) => void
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
): Promise<string | undefined> {
  const source = input.sourceClusterId ?? sourceClusterFromEnv()
  const restored = await input.rds.send(
    new RestoreDBClusterToPointInTimeCommand({
      SourceDBClusterIdentifier: source,
      DBClusterIdentifier: clusterId,
      RestoreType: 'copy-on-write',
      UseLatestRestorableTime: true,
      DeletionProtection: false,
      VpcSecurityGroupIds: [input.securityGroupId],
      DBSubnetGroupName: input.subnetGroupName,
      DBClusterParameterGroupName: SANITIZE_CLUSTER_PARAMETER_GROUP,
      BackupRetentionPeriod: 1,
      CopyTagsToSnapshot: false,
      EnableCloudwatchLogsExports: [],
      Tags: tags,
    }),
  )
  return restored.DBCluster?.DBClusterArn
}

async function createInstance(
  input: IsolateInput,
  clusterId: string,
  instanceId: string,
  tags: Tag[],
  instanceClass: string,
): Promise<string | undefined> {
  const created = await input.rds.send(
    new CreateDBInstanceCommand({
      DBInstanceIdentifier: instanceId,
      DBClusterIdentifier: clusterId,
      DBInstanceClass: instanceClass,
      Engine: 'aurora-mysql',
      DBParameterGroupName: SANITIZE_INSTANCE_PARAMETER_GROUP,
      PubliclyAccessible: false,
      EnablePerformanceInsights: false,
      MonitoringInterval: 0,
      Tags: tags,
    }),
  )
  return created.DBInstance?.DBInstanceArn
}

/** The source writer's class. Fails closed when it cannot be read or is serverless. */
export async function readWriterClass(rds: RDSClient, sourceId: string): Promise<string> {
  const described = await rds.send(new DescribeDBClustersCommand({ DBClusterIdentifier: sourceId }))
  const writers = (described.DBClusters?.[0]?.DBClusterMembers ?? []).filter(
    (member) => member.IsClusterWriter === true && member.DBInstanceIdentifier,
  )
  const writer = writers.length === 1 ? writers[0] : undefined
  if (writer?.DBInstanceIdentifier === undefined) throw new Error('source writer is unreadable')
  const instance = await rds.send(
    new DescribeDBInstancesCommand({ DBInstanceIdentifier: writer.DBInstanceIdentifier }),
  )
  const instanceClass = instance.DBInstances?.[0]?.DBInstanceClass
  if (
    instanceClass === undefined ||
    instanceClass === 'db.serverless' ||
    instanceClass.length === 0
  ) {
    throw new Error('source writer class is unreadable')
  }
  return instanceClass
}

/**
 * Copy-on-write restore from quiver-prod-aurora. The instance class is the source writer's. IAM:
 * RdsRestoreSource, RdsCreateInstance. KmsKeyId is not set; the clone keeps the source CMK
 * (kms:CreateGrant with kms:ViaService rds, no key id in code). If the restore is refused for a
 * state or capacity reason the run stops with a named error and makes no other restore call.
 */
export async function isolateCluster(input: IsolateInput): Promise<IsolatedCluster> {
  await assertNoSanitizeCluster(input.rds)
  const clusterId = `quiver-sanitize-${input.runId}`
  const instanceId = instanceIdFor(clusterId)
  const source = input.sourceClusterId ?? sourceClusterFromEnv()
  const instanceClass = await readWriterClass(input.rds, source)
  logInfo('clone class', { phase: 'clone', class: instanceClass })
  const tags = cloneTags(input.runId, ttlIso(input.asOf))
  const sleep = input.sleep ?? delay
  input.onCluster?.(clusterId)
  let clusterArn: string | undefined
  try {
    clusterArn = await restoreCopyOnWrite(input, clusterId, tags)
  } catch (err) {
    if (!pointInTimeUnavailable(err)) throw err
    logSafeError('copy-on-write restore failed', err, { clusterId })
    throw new CopyOnWriteUnavailableError()
  }
  const instanceArn = await createInstance(input, clusterId, instanceId, tags, instanceClass)
  input.onRestored?.(clusterId, { clusterArn, instanceArn })
  await waitAvailable(input.rds, clusterId, instanceId, sleep)
  return { clusterId, instanceId }
}
