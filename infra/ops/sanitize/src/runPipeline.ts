import type { Readable } from 'node:stream'
import {
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  type RDSClient,
} from '@aws-sdk/client-rds'
import type { ECSClient } from '@aws-sdk/client-ecs'
import type { S3Client } from '@aws-sdk/client-s3'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import {
  buildRunFinal,
  buildRunNotice,
  buildRunQuarantine,
  buildRunStart,
  splitQuarantine,
  type AuditSink,
  type AuditSmoke,
  type CloneKind,
  type RunOutcome,
  type TeardownResult,
} from './audit/auditRecord.js'
import { isolateCluster, sourceClusterFromEnv } from './isolate/cloneCluster.js'
import { startLeaseRenewal } from './isolate/leaseRenewal.js'
import {
  connectToDescribedEndpoint,
  fetchPepper,
  rotateMasterPassword,
} from './isolate/clonePassword.js'
import { identityProbe } from './isolate/identityProbe.js'
import { preflight } from './isolate/preflight.js'
import { checkProvenance } from './isolate/provenanceGate.js'
import { assertSoleRunTask, type TaskIdentity } from './isolate/liveRuns.js'
import { teardownClone } from './isolate/teardown.js'
import { logInfo, logSafeError } from './log.js'
import { SmokeFailure } from './smoke/smokeFailure.js'
import type { DumpSpawn } from './pack/packDump.js'
import { sanitizeConnection, type PipelineConn, type SanitizeResult } from './sanitizeConnection.js'

export type StopAfter = 'gate' | 'probe' | 'coverage' | 'preflight'

export type { PipelineConn } from './sanitizeConnection.js'

export interface RunEnv {
  rds: RDSClient
  ecs: ECSClient
  /** This task's own ARN and cluster, from the container metadata. Throws if unreadable. */
  taskIdentity: () => Promise<TaskIdentity>
  secrets: SecretsManagerClient
  s3: S3Client
  /** One JSON line per run event. A failed start write stops the run before the clone call. */
  audit: AuditSink
  connect: (target: { host: string; password: string }) => Promise<PipelineConn>
  pepperSecretId: string
  mapPath: string
  determinationPath: string
  /** Fixture pin. The cloud entry point leaves this unset. */
  addendumPin?: string | null
  securityGroupId: string
  subnetGroupName: string
  bucket: string
  kmsKeyId: string
  sanitizerCommit: string
  operatorArn: string
  censusEdition: string
  censusSha256: string
  populations?: Record<string, number>
  mysqldumpVersion: () => Promise<string>
  spawnDump?: DumpSpawn
  putBody?: (key: string, body: Readable) => Promise<void>
  database: string
  dbUser: string
  sleep?: (ms: number) => Promise<void>
  /** Registers a SIGTERM handler and returns its remover. Defaults to `process.once`. */
  onTerminate?: (handler: () => void) => () => void
  /** Called after the aborted line is written. Defaults to `process.exit`. */
  exit?: (code: number) => void
}

export interface RunInput {
  runId: string
  stopAfter?: StopAfter
  asOf?: Date
}

interface RunState {
  cloneId: string | null
  cloneKind: CloneKind
  smoke: AuditSmoke
  jsonWalkMs: number
  packKey: string | null
  packSha256: string | null
  pepper: string
  mapVersion: number
  mapSha256: string
  finished: boolean
  stopRenewal?: () => void
  edgeCases?: SanitizeResult['edgeCases']
  quarantineHashes?: SanitizeResult['quarantineHashes']
}

async function describedCluster(rds: RDSClient, clusterId: string) {
  const described = await rds.send(
    new DescribeDBClustersCommand({ DBClusterIdentifier: clusterId }),
  )
  const cluster = described.DBClusters?.[0]
  if (!cluster) throw new Error('described clone is missing')
  return cluster
}

async function afterConnect(
  env: RunEnv,
  input: RunInput,
  state: RunState,
  conn: PipelineConn,
  password: string,
): Promise<void> {
  await sanitizeConnection(
    conn,
    {
      runId: input.runId,
      asOf: input.asOf ?? new Date(),
      source: 'prod-clone',
      mapPath: env.mapPath,
      determinationPath: env.determinationPath,
      mysqldumpVersion: env.mysqldumpVersion,
      addendumPin: env.addendumPin,
      getPepper: async () => {
        state.pepper = await fetchPepper(env.secrets, env.pepperSecretId)
        return state.pepper
      },
      populations: env.populations,
      stopAfter:
        input.stopAfter === 'coverage' || input.stopAfter === 'preflight'
          ? input.stopAfter
          : undefined,
      sanitizerCommit: env.sanitizerCommit,
      clone: { id: state.cloneId!, kind: state.cloneKind },
      mysql: { host: conn.host, user: env.dbUser, password, database: env.database },
      pack: {
        kind: 's3',
        s3: env.s3,
        bucket: env.bucket,
        kmsKeyId: env.kmsKeyId,
        putBody: env.putBody,
      },
      spawnDump: env.spawnDump,
    },
    state,
  )
  for (const column of state.edgeCases ?? []) {
    if (!column.high_share) continue
    await env.audit.write(
      `run/${input.runId}`,
      buildRunNotice({
        runId: input.runId,
        column: `${column.table}.${column.column}`,
        share: column.share,
        reason: column.reason_code,
        pepper: state.pepper,
      }),
    )
  }
}

function freshState(loaded: { map: { map_version: number }; mapSha256: string }): RunState {
  return {
    cloneId: null,
    cloneKind: 'clone',
    smoke: 'not_run',
    jsonWalkMs: 0,
    packKey: null,
    packSha256: null,
    pepper: 'pepper-not-loaded',
    mapVersion: loaded.map.map_version,
    mapSha256: loaded.mapSha256,
    finished: false,
  }
}

async function executeRun(
  env: RunEnv,
  input: RunInput,
  state: RunState,
  asOf: Date,
): Promise<void> {
  await assertSoleRunTask(env.ecs, await env.taskIdentity())
  const isolated = await isolateCluster({
    rds: env.rds,
    runId: input.runId,
    asOf,
    securityGroupId: env.securityGroupId,
    subnetGroupName: env.subnetGroupName,
    sleep: env.sleep,
    onCluster: (clusterId) => {
      state.cloneId = clusterId
    },
    onRestored: (clusterId, arns) => {
      if (!arns.clusterArn || !arns.instanceArn) return
      state.stopRenewal = startLeaseRenewal({
        rds: env.rds,
        clusterArn: arns.clusterArn,
        instanceArn: arns.instanceArn,
        runId: input.runId,
        cloneId: clusterId,
      })
    },
  })
  state.cloneId = isolated.clusterId
  const described = await describedCluster(env.rds, isolated.clusterId)
  const source = await describedCluster(env.rds, sourceClusterFromEnv())
  const instanceId = described.DBClusterMembers?.[0]?.DBInstanceIdentifier ?? ''
  const instance = await env.rds.send(
    new DescribeDBInstancesCommand({ DBInstanceIdentifier: instanceId }),
  )
  const gate = checkProvenance({
    cluster: described,
    instance: instance.DBInstances?.[0] ?? {},
    runId: input.runId,
    securityGroupId: env.securityGroupId,
    sourceKmsKeyId: source.KmsKeyId ?? '',
  })
  if (input.stopAfter === 'gate') return
  const password = await rotateMasterPassword(env.rds, gate.clusterId, env.sleep)
  const conn = (await connectToDescribedEndpoint({
    connect: env.connect,
    endpoint: gate.endpoint,
    password,
    sleep: env.sleep,
  })) as PipelineConn
  await identityProbe(conn, gate.instanceId)
  if (input.stopAfter === 'probe') return
  await afterConnect(env, input, state, conn, password)
}

function errorName(error: unknown): string {
  if (error instanceof Error && error.name.length > 0) return error.name
  return 'Error'
}

function noteFailure(state: RunState, error: unknown, runId: string): void {
  if (error instanceof SmokeFailure) state.smoke = 'fail'
  logSafeError('sanitize run failed', error, { runId })
}

interface Cleanup {
  teardownFailed: boolean
  auditFailed: boolean
}

function runLine(env: RunEnv, input: RunInput, state: RunState, asOf: Date) {
  return {
    runId: input.runId,
    operatorArn: env.operatorArn,
    asOf: asOf.toISOString(),
    mapVersion: state.mapVersion,
    mapSha256: state.mapSha256,
    sanitizerCommit: env.sanitizerCommit,
    censusEdition: env.censusEdition,
    censusSha256: env.censusSha256,
    stopAfter: input.stopAfter ?? null,
    pepper: state.pepper,
  }
}

async function tearDown(env: RunEnv, state: RunState): Promise<TeardownResult> {
  if (!state.cloneId) return 'none'
  try {
    await teardownClone(env.rds, state.cloneId)
    return 'ok'
  } catch (error) {
    logInfo('clone teardown failed', { error: errorName(error) })
    return 'failed'
  }
}

async function finishRun(
  env: RunEnv,
  input: RunInput,
  state: RunState,
  asOf: Date,
  outcome: RunOutcome,
): Promise<Cleanup> {
  state.stopRenewal?.()
  state.stopRenewal = undefined
  if (state.finished) return { teardownFailed: false, auditFailed: false }
  state.finished = true
  const teardown = await tearDown(env, state)
  try {
    await env.audit.write(
      `run/${input.runId}`,
      buildRunFinal({
        ...runLine(env, input, state, asOf),
        outcome,
        cloneKind: state.cloneKind,
        smoke: state.smoke,
        jsonWalkMs: state.jsonWalkMs,
        packKey: state.packKey,
        packSha256: state.packSha256,
        teardown,
        quarantineCounts: (state.edgeCases ?? []).map((column) => ({
          column: `${column.table}.${column.column}`,
          reason: column.reason_code,
          rows: column.rows_affected,
        })),
        quarantineHashes: splitQuarantine(
          (state.quarantineHashes ?? []).map((row) => ({
            table: row.table,
            column: row.column,
            reason: row.reason_code,
            hash: row.hash,
          })),
        )[0],
      }),
    )
    const rest = splitQuarantine(
      (state.quarantineHashes ?? []).map((row) => ({
        table: row.table,
        column: row.column,
        reason: row.reason_code,
        hash: row.hash,
      })),
    ).slice(1)
    for (const group of rest) {
      await env.audit.write(`run/${input.runId}`, buildRunQuarantine(input.runId, group))
    }
  } catch (error) {
    logInfo('audit write failed', { error: errorName(error) })
    return { teardownFailed: teardown === 'failed', auditFailed: true }
  }
  return { teardownFailed: teardown === 'failed', auditFailed: false }
}

function rethrowCleanup(thrown: unknown, cleanup: Cleanup): void {
  if (thrown !== undefined) throw thrown
  if (cleanup.auditFailed) throw new Error('audit write failed')
  if (cleanup.teardownFailed) throw new Error('clone teardown failed')
}

/**
 * A stopped task gets SIGTERM, then SIGKILL after the grace period. Write the aborted line and
 * tear the clone down if the signal lets us. Delivery is best effort: a start line with no final
 * line still means the run failed.
 */
function watchTerminate(env: RunEnv, input: RunInput, state: RunState, asOf: Date): () => void {
  const register =
    env.onTerminate ??
    ((handler: () => void) => {
      process.once('SIGTERM', handler)
      return () => process.removeListener('SIGTERM', handler)
    })
  return register(() => {
    void finishRun(env, input, state, asOf, 'aborted').finally(() =>
      (env.exit ?? process.exit)(143),
    )
  })
}

export async function runPipeline(env: RunEnv, input: RunInput): Promise<void> {
  const asOf = input.asOf ?? new Date()
  const loaded = await preflight({
    runId: input.runId,
    mapPath: env.mapPath,
    determinationPath: env.determinationPath,
    mysqldumpVersion: env.mysqldumpVersion,
    addendumPin: env.addendumPin,
  })
  const state = freshState(loaded)
  const stopWatching = watchTerminate(env, input, state, asOf)
  let thrown: unknown
  let cleanup: Cleanup = { teardownFailed: false, auditFailed: false }
  try {
    await env.audit.write(`run/${input.runId}`, buildRunStart(runLine(env, input, state, asOf)))
    await executeRun(env, input, state, asOf)
  } catch (error) {
    thrown = error
    noteFailure(state, error, input.runId)
  } finally {
    stopWatching()
    cleanup = await finishRun(env, input, state, asOf, thrown === undefined ? 'success' : 'failed')
  }
  rethrowCleanup(thrown, cleanup)
}
