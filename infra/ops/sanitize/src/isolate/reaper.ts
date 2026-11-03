import { DescribeDBInstancesCommand, type DBCluster, type RDSClient } from '@aws-sdk/client-rds'
import { logInfo } from '../log.js'
import { buildReapEvent, type AuditSink } from '../audit/auditRecord.js'
import { listSanitizeClusters } from './cloneCluster.js'
import { LEASE, resolveLease, type LeaseConfig } from './leaseConfig.js'
import { decideReap, type ReapDecision, type ReapFacts } from './reapDecision.js'
import { matchClone, type CloneMatch, type TaskView } from './taskMatch.js'
import { teardownClone } from './teardown.js'

function tagValue(cluster: DBCluster, key: string): string | undefined {
  return cluster.TagList?.find((item) => item.Key === key)?.Value
}

function namedClone(cluster: DBCluster): boolean {
  const id = cluster.DBClusterIdentifier ?? ''
  if (!id.startsWith('quiver-sanitize-') || id.includes('prod') || id.includes('test')) return false
  return tagValue(cluster, 'quiver:sanitize-clone') === 'true'
}

/** True when a named clone's ttl is missing, unreadable, or already past. */
export function isExpiredClone(cluster: DBCluster, now: Date): boolean {
  if (!namedClone(cluster)) return false
  const ttl = tagValue(cluster, 'quiver:ttl')
  if (!ttl) return true
  const expires = Date.parse(ttl)
  if (!Number.isFinite(expires)) return true
  return expires < now.getTime()
}

function earlierCreate(cluster: DBCluster, instanceCreatedAt: number | null): number | null {
  const times: number[] = []
  if (cluster.ClusterCreateTime instanceof Date) times.push(cluster.ClusterCreateTime.getTime())
  if (instanceCreatedAt !== null) times.push(instanceCreatedAt)
  if (times.length === 0) return null
  return Math.min(...times)
}

function factsFor(
  cluster: DBCluster,
  now: Date,
  tasks: TaskView[] | 'failed' | undefined,
  instanceCreatedAt: number | null,
): ReapFacts {
  const createdAt = earlierCreate(cluster, instanceCreatedAt)
  const tags = cluster.TagList
  const raw = tags === undefined ? undefined : tagValue(cluster, 'quiver:ttl')
  const parsed = raw === undefined ? Number.NaN : Date.parse(raw)
  const leaseRead =
    tags === undefined
      ? 'failed'
      : raw === undefined
        ? 'missing'
        : Number.isFinite(parsed)
          ? 'ok'
          : 'unreadable'
  const matched = matchClone(tasks ?? [], tagValue(cluster, 'quiver:run-id'))
  return {
    now: now.getTime(),
    createdAt,
    status: cluster.Status,
    leaseAt: Number.isFinite(parsed) ? parsed : null,
    leaseRead,
    lookup: tags === undefined ? 'failed' : matched.lookup,
    matched: matched.matched,
    stoppedAt: matched.stoppedAt,
    stoppingAt: matched.stoppingAt,
  }
}

async function instanceCreatedAt(
  rds: RDSClient,
  instanceId: string,
): Promise<number | null | 'failed'> {
  try {
    const described = await rds.send(
      new DescribeDBInstancesCommand({ DBInstanceIdentifier: instanceId }),
    )
    const created = described.DBInstances?.[0]?.InstanceCreateTime
    return created instanceof Date ? created.getTime() : null
  } catch {
    return 'failed'
  }
}

export interface ReapOptions {
  config?: LeaseConfig
  audit?: AuditSink
  passId?: string
  tasks?: TaskView[] | 'failed'
  stopTask?: (taskArn: string) => Promise<void>
  /** Count of AWS Backup recovery points for the cluster ARN. `failed` is a lookup error. */
  recoveryPoints?: (clusterArn: string) => Promise<number | 'failed'>
}

interface PassState {
  fault: boolean
  deleted: string[]
}

function acceptedId(cluster: DBCluster): string | undefined {
  const id = cluster.DBClusterIdentifier
  if (
    id === undefined ||
    !id.startsWith('quiver-sanitize-') ||
    id.includes('prod') ||
    id.includes('test')
  ) {
    return undefined
  }
  if (cluster.TagList !== undefined && !namedClone(cluster)) return undefined
  return id
}

async function writeReap(
  options: ReapOptions,
  stream: string,
  pass: PassState,
  event: 'reap.delete' | 'reap.skip' | 'task-stop',
  cloneId: string,
  reason: string,
  runId?: string,
): Promise<void> {
  if (!options.audit) return
  try {
    await options.audit.write(stream, buildReapEvent({ event, cloneId, reason, runId }))
  } catch {
    pass.fault = true
  }
}

async function noteRecovery(
  options: ReapOptions,
  cluster: DBCluster,
  id: string,
  pass: PassState,
): Promise<void> {
  if (!options.recoveryPoints) return
  const arn = cluster.DBClusterArn ?? ''
  const points = arn === '' ? 'failed' : await options.recoveryPoints(arn)
  if (points !== 'failed' && points <= 0) return
  if (points !== 'failed') logInfo('clone recovery point', { cloneId: id })
  pass.fault = true
}

async function applyDecision(
  rds: RDSClient,
  cluster: DBCluster,
  id: string,
  created: number | 'failed' | null,
  options: ReapOptions,
  pass: PassState,
  stream: string,
  decision: ReapDecision,
  matched: CloneMatch,
): Promise<void> {
  const runId = tagValue(cluster, 'quiver:run-id')
  if (
    decision.reason === 'hard-max' &&
    matched.matched === 'running' &&
    matched.taskArn &&
    options.stopTask
  ) {
    try {
      await options.stopTask(matched.taskArn)
    } catch {
      pass.fault = true
    }
    await writeReap(options, stream, pass, 'task-stop', id, 'hard-max', runId)
  }
  if (decision.action !== 'delete') {
    logInfo('reap skip', { cloneId: id, reason: decision.reason })
    await writeReap(options, stream, pass, 'reap.skip', id, decision.reason, runId)
    return
  }
  try {
    await teardownClone(rds, id)
  } catch {
    pass.fault = true
    logInfo('reap delete failed', { cloneId: id, reason: decision.reason })
    await writeReap(options, stream, pass, 'reap.delete', id, 'delete-failed', runId)
    return
  }
  pass.deleted.push(id)
  logInfo('reaper deleted clone', { cloneId: id, reason: decision.reason })
  await writeReap(options, stream, pass, 'reap.delete', id, decision.reason, runId)
  if (cluster.TagList === undefined || created === 'failed') pass.fault = true
}

async function considerClone(
  rds: RDSClient,
  cluster: DBCluster,
  now: Date,
  options: ReapOptions,
  config: LeaseConfig,
  pass: PassState,
  stream: string,
): Promise<void> {
  const id = acceptedId(cluster)
  if (id === undefined) return
  if (cluster.TagList === undefined) pass.fault = true
  if (cluster.DeletionProtection === true) {
    logInfo('clone deletion protection', { cloneId: id })
    pass.fault = true
    return
  }
  const member = cluster.DBClusterMembers?.[0]?.DBInstanceIdentifier
  const created = member === undefined ? null : await instanceCreatedAt(rds, member)
  if (created === 'failed') pass.fault = true
  await noteRecovery(options, cluster, id, pass)
  const matched = matchClone(options.tasks ?? [], tagValue(cluster, 'quiver:run-id'))
  const decision = decideReap(
    factsFor(cluster, now, options.tasks, created === 'failed' ? null : created),
    config,
  )
  await applyDecision(rds, cluster, id, created, options, pass, stream, decision, matched)
}

/**
 * Deletes sanitize clones that the lease rules say are finished. A bad lease config still reaps
 * on the defaults and then fails the pass. IAM for the deletes is the same as teardown.
 */
export async function reapExpiredClones(
  rds: RDSClient,
  now: Date = new Date(),
  options: ReapOptions = {},
): Promise<string[]> {
  const resolved = resolveLease(options.config ?? LEASE)
  let clusters
  try {
    clusters = await listSanitizeClusters(rds)
  } catch {
    logInfo('reap pass failed')
    throw new Error('reap pass failed')
  }
  const pass: PassState = { fault: resolved.fault || options.tasks === 'failed', deleted: [] }
  const stream = `reap/${options.passId ?? 'pass'}`
  for (const cluster of clusters) {
    await considerClone(rds, cluster, now, options, resolved.config, pass, stream)
  }
  if (pass.fault) {
    logInfo('reap pass failed')
    throw new Error('reap pass failed')
  }
  logInfo('reap pass ok')
  return pass.deleted
}
