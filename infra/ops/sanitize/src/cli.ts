import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BackupClient, ListRecoveryPointsByResourceCommand } from '@aws-sdk/client-backup'
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs'
import { ECRClient } from '@aws-sdk/client-ecr'
import { ECSClient, ListTagsForResourceCommand, StopTaskCommand } from '@aws-sdk/client-ecs'
import { SSMClient } from '@aws-sdk/client-ssm'
import { RDSClient } from '@aws-sdk/client-rds'
import { S3Client } from '@aws-sdk/client-s3'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { STSClient } from '@aws-sdk/client-sts'
import mysql from 'mysql2/promise'
import { createAuditSink } from './audit/auditRecord.js'
import { readCensusDir } from './audit/census.js'
import { connectMysql, mysqlTlsOptions } from './connectMysql.js'
import { LOCAL_WARNING, transformLocal } from './local/transformLocal.js'
import { fetchPack, fetchS3Client } from './fetch/fetchPack.js'
import { readTaskIdentity } from './isolate/liveRuns.js'
import { resolveFixedGatePaths } from './map/gatePaths.js'
import { imageCommitText } from './pin/imageSchema.js'
import { IMAGE_COMMIT_PATH } from './pin/targets.js'
import { parseTaskDocument, type TaskTag } from './pin/taskPin.js'
import { reapExpiredClones } from './isolate/reaper.js'
import { listRunTasks } from './isolate/taskMatch.js'
import { runStatus } from './operator/runStatus.js'
import { stopRun } from './operator/runStop.js'
import { readMysqldumpVersion } from './isolate/preflight.js'
import { logInfo, logSafeError } from './log.js'
import { assertLocalHost, isLocalHost } from './localHost.js'
import { restorePack } from './restore/restorePack.js'
import type { SqlConn } from './sqlConn.js'
import { runPipeline, type StopAfter } from './runPipeline.js'
import { assertConstant } from './pin/pinCheck.js'
import { RUN_FAMILY } from './pin/targets.js'
import { pinAws } from './pin/pinAws.js'
import { readPin, realClock } from './pin/pinClients.js'
import { startRun } from './start.js'

function env(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

function envOr(name: string, fallback: string): string {
  const value = process.env[name]
  return value && value.length > 0 ? value : fallback
}

function envAny(primary: string, alias: string): string {
  const value = process.env[primary] || process.env[alias]
  if (!value) throw new Error(`missing ${primary}`)
  return value
}

async function readContainerDocument() {
  const base = process.env.ECS_CONTAINER_METADATA_URI_V4
  if (!base) return parseTaskDocument(null)
  try {
    const response = await globalThis.fetch(`${base}/task`)
    if (!response.ok) return parseTaskDocument(null)
    return parseTaskDocument(await response.json())
  } catch {
    return parseTaskDocument(null)
  }
}

async function listSanitizeTags(ecs: ECSClient, taskArn: string): Promise<TaskTag[]> {
  const listed = await ecs.send(new ListTagsForResourceCommand({ resourceArn: taskArn }))
  return (listed.tags ?? []).map((tag) => ({ key: tag.key ?? '', value: tag.value ?? '' }))
}

function readImageCommit(): string | null {
  try {
    return imageCommitText(readFileSync(IMAGE_COMMIT_PATH, 'utf8'))
  } catch {
    return null
  }
}

function packageRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..')
}

function censusInputs(): { edition: string; sha256: string; populations: Record<string, number> } {
  const dir = envOr('SANITIZE_CENSUS_DIR', join(packageRoot(), 'census'))
  const loaded = readCensusDir(dir)
  return {
    edition: envOr('SANITIZE_CENSUS_EDITION', loaded.edition),
    sha256: envOr('SANITIZE_CENSUS_SHA256', loaded.sha256),
    populations: loaded.populations,
  }
}

function databaseName(): string {
  return envOr('SANITIZE_DATABASE', 'quiver')
}

function dbUser(): string {
  return envOr('SANITIZE_DB_USER', 'quiver_admin')
}

/** An empty or malformed port is an error, never port 0. */
export function dbPort(): number {
  const raw = envOr('SANITIZE_DB_PORT', '3306')
  const port = Number(raw)
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    throw new Error('SANITIZE_DB_PORT must be a port number')
  }
  return port
}

function devOperatorEmail(argv: readonly string[]): string | undefined {
  const index = argv.indexOf('--dev-operator')
  if (index === -1) return undefined
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('--') || !/^[^\s@]+@[^\s@]+$/.test(value)) {
    throw new Error('--dev-operator requires an email address')
  }
  return value
}

function stopAfter(argv: readonly string[]): StopAfter | undefined {
  const index = argv.indexOf('--stop-after')
  const value = index === -1 ? undefined : argv[index + 1]
  if (value === undefined) return undefined
  if (value === 'gate' || value === 'probe' || value === 'coverage' || value === 'preflight') {
    return value
  }
  throw new Error('--stop-after must be gate, probe, coverage, or preflight')
}

export async function start(argv: readonly string[]): Promise<void> {
  const phase = stopAfter(argv)
  const ecs = new ECSClient({ region: 'us-east-2' })
  const started = await startRun({
    ecs,
    cluster: env('SANITIZE_ECS_CLUSTER'),
    taskDefinition: envOr('SANITIZE_TASK_DEFINITION', ''),
    subnets: env('SANITIZE_SUBNETS').split(','),
    securityGroups: env('SANITIZE_SECURITY_GROUPS').split(','),
    operatorArn: env('SANITIZE_OPERATOR_ARN'),
    command: phase === undefined ? ['run'] : ['run', '--stop-after', phase],
    resolvePin: () =>
      readPin(
        pinAws(ecs, new ECRClient({ region: 'us-east-2' }), new SSMClient({ region: 'us-east-2' })),
      ),
    audit: createAuditSink({
      client: new CloudWatchLogsClient({ region: 'us-east-2' }),
      group: env('SANITIZE_AUDIT_LOG_GROUP'),
    }),
  })
  logInfo('started', { runId: started.runId, taskArn: started.taskArn })
}

export async function run(argv: readonly string[]): Promise<void> {
  const gatePaths = resolveFixedGatePaths(packageRoot(), {
    mapPath: process.env.SANITIZE_MAP_PATH,
    determinationPath: process.env.SANITIZE_DETERMINATION_PATH,
  })
  const census = censusInputs()
  const user = dbUser()
  const database = databaseName()
  const ecs = new ECSClient({ region: 'us-east-2' })
  const aws = pinAws(
    ecs,
    new ECRClient({ region: 'us-east-2' }),
    new SSMClient({ region: 'us-east-2' }),
  )
  await runPipeline(
    {
      rds: new RDSClient({ region: 'us-east-2' }),
      ecs,
      taskIdentity: () => readTaskIdentity(),
      readTaskDocument: readContainerDocument,
      listTaskTags: (taskArn) => listSanitizeTags(ecs, taskArn),
      resolvePin: (task) =>
        readPin(aws, realClock, task).then((read) => ({ decision: read.decision })),
      imageCommit: readImageCommit,
      audit: createAuditSink({
        client: new CloudWatchLogsClient({ region: 'us-east-2' }),
        group: env('SANITIZE_AUDIT_LOG_GROUP'),
      }),
      secrets: new SecretsManagerClient({ region: 'us-east-2' }),
      s3: new S3Client({ region: 'us-east-2' }),
      connect: (target) =>
        connectMysql({ host: target.host, user, password: target.password, database }),
      pepperSecretId: env('SANITIZE_PEPPER_SECRET_ID'),
      ...gatePaths,
      securityGroupId: envAny('SANITIZE_CLONE_SECURITY_GROUP_ID', 'SANITIZE_CLONE_SG'),
      subnetGroupName: envAny('SANITIZE_DB_SUBNET_GROUP', 'SANITIZE_SUBNET_GROUP'),
      bucket: envAny('SANITIZE_DISTRIBUTION_BUCKET', 'SANITIZE_BUCKET'),
      kmsKeyId: envAny('SANITIZE_CENTRAL_CMK_ARN', 'SANITIZE_KMS_KEY_ID'),
      sanitizerCommit: env('SANITIZE_COMMIT'),
      operatorArn: env('SANITIZE_OPERATOR_ARN'),
      censusEdition: census.edition,
      censusSha256: census.sha256,
      populations: census.populations,
      mysqldumpVersion: readMysqldumpVersion,
      database,
      dbUser: user,
    },
    { runId: env('SANITIZE_RUN_ID'), stopAfter: stopAfter(argv) },
  )
}

function flag(argv: readonly string[], name: string, command = 'fetch'): string {
  const index = argv.indexOf(name)
  const value = index === -1 ? undefined : argv[index + 1]
  if (value === undefined || value.startsWith('--') || value.length === 0) {
    throw new Error(`${command} requires ${name} <value>`)
  }
  return value
}

/** Operator role only. Writes the purpose record, then downloads and verifies one pack. */
export async function fetch(argv: readonly string[]): Promise<void> {
  const runId = flag(argv, '--run')
  const result = await fetchPack(
    {
      s3: fetchS3Client(runId),
      sts: new STSClient({ region: 'us-east-2' }),
      audit: createAuditSink({
        client: new CloudWatchLogsClient({ region: 'us-east-2' }),
        group: env('SANITIZE_AUDIT_LOG_GROUP'),
      }),
      bucket: envAny('SANITIZE_DISTRIBUTION_BUCKET', 'SANITIZE_BUCKET'),
    },
    { runId, purpose: flag(argv, '--purpose'), outDir: flag(argv, '--out') },
  )
  logInfo('fetched', { runId, sha256: result.sha256 })
}

/** Operator role only. Read only: the task state, the run's audit lines and its latest progress line. */
export async function status(argv: readonly string[]): Promise<void> {
  const result = await runStatus(
    {
      ecs: new ECSClient({ region: 'us-east-2' }),
      logs: new CloudWatchLogsClient({ region: 'us-east-2' }),
      cluster: env('SANITIZE_ECS_CLUSTER'),
      auditGroup: env('SANITIZE_AUDIT_LOG_GROUP'),
    },
    flag(argv, '--run', 'status'),
  )
  logInfo('status', { ...result, progress: undefined, ...result.progress })
}

/** Operator role only. Records the intent first, then stops the one tagged task of the run. */
export async function stop(argv: readonly string[]): Promise<void> {
  const runId = flag(argv, '--run', 'stop')
  const result = await stopRun(
    {
      ecs: new ECSClient({ region: 'us-east-2' }),
      sts: new STSClient({ region: 'us-east-2' }),
      audit: createAuditSink({
        client: new CloudWatchLogsClient({ region: 'us-east-2' }),
        group: env('SANITIZE_AUDIT_LOG_GROUP'),
      }),
      cluster: env('SANITIZE_ECS_CLUSTER'),
    },
    runId,
  )
  logInfo('stop requested', { runId, taskArn: result.taskArn })
}

const USAGE = `usage: sanitize <command>
  start [--stop-after gate|probe|coverage|preflight]   start the cloud run (operator role)
  run                                        the cloud run itself (inside the task)
  reap                                       delete expired sanitize clones
  fetch --run <id> --purpose <text> --out <dir>   download and verify one pack (operator role)
  status --run <id>                          the run's task state and latest progress line (operator role)
  stop --run <id>                            record the intent, then stop the run's task (operator role)
  restore [--verify-only] [--allow-remote-host] [--dev-operator <email>]   restore a pack. Refuses database quiver. A non-local host needs --allow-remote-host. --dev-operator stays on this machine.
  transform --local [--pack-out <dir>]       transform a local MySQL database to a local pack
${LOCAL_WARNING}`

/** Local mode: no AWS client is built on this path. Synthetic data only. */
export async function transform(argv: readonly string[]): Promise<void> {
  if (argv.includes('--help')) return help()
  if (!argv.includes('--local')) throw new Error('transform requires --local')
  await transformLocal(argv, process.env, {
    connect: connectMysql,
    mysqldumpVersion: readMysqldumpVersion,
    mapPath: envOr('SANITIZE_MAP_PATH', join(packageRoot(), 'classification-map.yaml')),
    determinationPath: envOr(
      'SANITIZE_DETERMINATION_PATH',
      join(packageRoot(), 'expert-determination.yaml'),
    ),
    sanitizerCommit: envOr('SANITIZE_COMMIT', '0'.repeat(40)),
    port: dbPort,
  })
}

function help(): void {
  process.stdout.write(`${USAGE}\n`)
}

async function recoveryPointCount(
  backup: BackupClient,
  clusterArn: string,
): Promise<number | 'failed'> {
  try {
    const listed = await backup.send(
      new ListRecoveryPointsByResourceCommand({ ResourceArn: clusterArn, MaxResults: 1 }),
    )
    const count = listed.RecoveryPoints?.length ?? 0
    return count > 0 || listed.NextToken !== undefined ? Math.max(count, 1) : 0
  } catch {
    return 'failed'
  }
}

export async function reap(): Promise<void> {
  try {
    assertConstant(process.env.SANITIZE_RUN_FAMILY, RUN_FAMILY)
  } catch {
    logInfo('reap pass failed')
    throw new Error('reap pass failed')
  }
  const cluster = process.env.SANITIZE_ECS_CLUSTER
  const family = RUN_FAMILY
  const group = process.env.SANITIZE_AUDIT_LOG_GROUP
  const ecs = new ECSClient({ region: 'us-east-2' })
  const backup = new BackupClient({ region: 'us-east-2' })
  const tasks = cluster ? await listRunTasks(ecs, cluster, family) : 'failed'
  await reapExpiredClones(new RDSClient({ region: 'us-east-2' }), new Date(), {
    tasks: group ? tasks : 'failed',
    audit: group
      ? createAuditSink({ client: new CloudWatchLogsClient({ region: 'us-east-2' }), group })
      : undefined,
    stopTask:
      cluster === undefined
        ? undefined
        : async (taskArn) => {
            await ecs.send(new StopTaskCommand({ cluster, task: taskArn, reason: 'hard-max' }))
          },
    recoveryPoints: (clusterArn) => recoveryPointCount(backup, clusterArn),
    passId: new Date().toISOString().replace(/[:.]/g, '-'),
  })
}

async function openDevConn(host: string): Promise<SqlConn & { close: () => Promise<void> }> {
  assertLocalHost(host)
  const opened = await mysql.createConnection({
    host,
    port: dbPort(),
    user: dbUser(),
    password: env('SANITIZE_DB_PASSWORD'),
    database: databaseName(),
    ssl: mysqlTlsOptions(),
  })
  return {
    host,
    query: async (sql, params) => {
      const [rows] = await opened.query(sql, params as never[])
      return Array.isArray(rows) ? rows : []
    },
    close: async () => {
      await opened.end()
    },
  }
}

function assertRestoreTarget(host: string, argv: readonly string[]): void {
  if (databaseName() === 'quiver') throw new Error('restore refuses protected database')
  if (!isLocalHost(host) && !argv.includes('--allow-remote-host')) {
    throw new Error('restore refuses non-local host')
  }
}

export async function restore(argv: readonly string[]): Promise<void> {
  if (argv.includes('--print-report')) {
    await restorePack({
      packPath: env('SANITIZE_PACK_PATH'),
      manifestPath: env('SANITIZE_MANIFEST_PATH'),
      host: '127.0.0.1',
      printReport: true,
    })
    return
  }
  const verifyOnly = argv.includes('--verify-only')
  const host = env('SANITIZE_RESTORE_HOST')
  if (verifyOnly) {
    return restorePack({
      packPath: env('SANITIZE_PACK_PATH'),
      manifestPath: env('SANITIZE_MANIFEST_PATH'),
      host,
      verifyOnly: true,
    })
  }
  assertRestoreTarget(host, argv)
  const devOperator = devOperatorEmail(argv)
  const conn = devOperator === undefined ? undefined : await openDevConn(host)
  try {
    await restorePack({
      packPath: env('SANITIZE_PACK_PATH'),
      manifestPath: env('SANITIZE_MANIFEST_PATH'),
      host,
      devOperatorEmail: devOperator,
      conn,
      mysql: {
        host,
        port: dbPort(),
        user: dbUser(),
        password: env('SANITIZE_DB_PASSWORD'),
        database: databaseName(),
      },
    })
  } finally {
    await conn?.close()
  }
}

const COMMANDS = 'command must be start, run, reap, restore, fetch, status, stop, or transform'

async function dispatch(command: string, argv: readonly string[]): Promise<void> {
  if (command === 'start') return start(argv)
  if (command === 'run') return run(argv)
  if (command === 'reap') return reap()
  if (command === 'restore') return restore(argv)
  if (command === 'fetch') return fetch(argv)
  if (command === 'status') return status(argv)
  if (command === 'stop') return stop(argv)
  if (command === 'transform') return transform(argv)
  throw new Error(COMMANDS)
}

export async function main(argv: readonly string[]): Promise<void> {
  const command = argv[0]
  if (!command) throw new Error(COMMANDS)
  if (command === '--help' || command === '-h' || command === 'help') return help()
  await dispatch(command, argv.slice(1))
}

export function reportCommandFailure(error: unknown): void {
  logSafeError('sanitize command failed', error)
  process.exitCode = 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(reportCommandFailure)
}
