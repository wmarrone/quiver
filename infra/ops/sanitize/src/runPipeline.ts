import type { Readable } from 'node:stream'
import { DescribeDBClustersCommand, type RDSClient } from '@aws-sdk/client-rds'
import type { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { S3Client } from '@aws-sdk/client-s3'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { putAuditRun, type AuditSmoke, type CloneKind } from './audit/auditRow.js'
import { isolateCluster } from './isolate/cloneCluster.js'
import {
  connectToDescribedEndpoint,
  fetchPepper,
  rotateMasterPassword,
} from './isolate/clonePassword.js'
import { identityProbe } from './isolate/identityProbe.js'
import { preflight } from './isolate/preflight.js'
import { checkProvenance } from './isolate/provenanceGate.js'
import { acquireLock, releaseLock } from './isolate/runLock.js'
import { teardownClone } from './isolate/teardown.js'
import { logInfo, logSafeError } from './log.js'
import { SmokeFailure } from './smoke/smokeFailure.js'
import type { DumpSpawn } from './pack/packDump.js'
import { sanitizeConnection, type PipelineConn } from './sanitizeConnection.js'

export type StopAfter = 'gate' | 'probe' | 'coverage'

export type { PipelineConn } from './sanitizeConnection.js'

export interface RunEnv {
  rds: RDSClient
  dynamo: DynamoDBClient
  secrets: SecretsManagerClient
  s3: S3Client
  connect: (target: { host: string; password: string }) => Promise<PipelineConn>
  lockTable: string
  auditTable: string
  pepperSecretId: string
  mapPath: string
  determinationPath: string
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
      getPepper: async () => {
        state.pepper = await fetchPepper(env.secrets, env.pepperSecretId)
        return state.pepper
      },
      populations: env.populations,
      stopAfter: input.stopAfter === 'coverage' ? 'coverage' : undefined,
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
  }
}

async function executeRun(
  env: RunEnv,
  input: RunInput,
  state: RunState,
  asOf: Date,
): Promise<void> {
  const isolated = await isolateCluster({
    rds: env.rds,
    runId: input.runId,
    asOf,
    securityGroupId: env.securityGroupId,
    subnetGroupName: env.subnetGroupName,
    sleep: env.sleep,
    onCluster: (clusterId, kind) => {
      state.cloneId = clusterId
      state.cloneKind = kind
    },
  })
  state.cloneId = isolated.clusterId
  state.cloneKind = isolated.kind
  const gate = checkProvenance({
    cluster: await describedCluster(env.rds, isolated.clusterId),
    runId: input.runId,
    snapshotClusterId: isolated.kind === 'snapshot' ? isolated.clusterId : undefined,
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

async function finishRun(
  env: RunEnv,
  input: RunInput,
  state: RunState,
  asOf: Date,
): Promise<Cleanup> {
  let teardownFailed = false
  if (state.cloneId) {
    try {
      await teardownClone(env.rds, state.cloneId)
    } catch (error) {
      teardownFailed = true
      logInfo('clone teardown failed', { error: errorName(error) })
    }
  }
  try {
    await releaseLock(env.dynamo, env.lockTable, input.runId)
  } catch (error) {
    logInfo('lock release failed', { error: errorName(error) })
  }
  try {
    await putAuditRun(env.dynamo, env.auditTable, {
      runId: input.runId,
      operatorArn: env.operatorArn,
      cloneKind: state.cloneKind,
      asOf: asOf.toISOString(),
      mapVersion: state.mapVersion,
      mapSha256: state.mapSha256,
      sanitizerCommit: env.sanitizerCommit,
      censusEdition: env.censusEdition,
      censusSha256: env.censusSha256,
      smoke: state.smoke,
      jsonWalkMs: state.jsonWalkMs,
      packKey: state.packKey,
      packSha256: state.packSha256,
      pepper: state.pepper,
    })
  } catch (error) {
    logInfo('audit write failed', { error: errorName(error) })
    return { teardownFailed, auditFailed: true }
  }
  return { teardownFailed, auditFailed: false }
}

function rethrowCleanup(thrown: unknown, cleanup: Cleanup): void {
  if (thrown !== undefined) throw thrown
  if (cleanup.auditFailed) throw new Error('audit write failed')
  if (cleanup.teardownFailed) throw new Error('clone teardown failed')
}

export async function runPipeline(env: RunEnv, input: RunInput): Promise<void> {
  const asOf = input.asOf ?? new Date()
  const loaded = await preflight({
    runId: input.runId,
    mapPath: env.mapPath,
    determinationPath: env.determinationPath,
    mysqldumpVersion: env.mysqldumpVersion,
  })
  const state = freshState(loaded)
  await acquireLock(env.dynamo, env.lockTable, input.runId, asOf.getTime())
  let thrown: unknown
  let cleanup: Cleanup = { teardownFailed: false, auditFailed: false }
  try {
    await executeRun(env, input, state, asOf)
  } catch (error) {
    thrown = error
    noteFailure(state, error, input.runId)
  } finally {
    cleanup = await finishRun(env, input, state, asOf)
  }
  rethrowCleanup(thrown, cleanup)
}
