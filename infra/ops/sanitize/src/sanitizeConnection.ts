import { join } from 'node:path'
import { logCloneShape } from './measure/visibility.js'
import { runWithLedger } from './badValues/currentLedger.js'
import { QuarantineLedger } from './badValues/ledger.js'
import { scanClassB } from './badValues/classBScan.js'
import { scanBadValues } from './badValues/scan.js'
import type { EdgeCaseColumn, QuarantineHash } from './badValues/ledger.js'
import { timed, type RunProgress } from './measure/progress.js'
import type { PoolOpts } from './parallel/pool.js'
import type { Readable } from 'node:stream'
import type { S3Client } from '@aws-sdk/client-s3'
import type { LoadedClassification } from './map/loadMap.js'
import { preflight } from './isolate/preflight.js'
import { fileSink, localPackName, s3PackKey, type PackSuffix } from './pack/packNames.js'
import {
  packDump,
  type DumpSpawn,
  type MysqlDumpTarget,
  type PackCloneKind,
  type PackInput,
  type PackSource,
} from './pack/packDump.js'
import { writePhases } from './runWrites.js'
import type { OrphanTally } from './remap/orphanPolicy.js'
import { coverageGate } from './schema-coverage/coverageGate.js'
import type { JsonKeyDrop } from './schema-coverage/jsonDropWarning.js'
import {
  assertSafeColumns,
  assertSchemaMatch,
  loadCloudDocuments,
  loadLocalDocuments,
  sanitizePackageRoot,
  SchemaStop,
  type ImageDocuments,
  type MigrationRow,
} from './pin/imageSchema.js'
import { assertSafeJsonIds } from './schema-coverage/safeJsonIds.js'
import { jsonPathWalk, type StreamConn } from './schema-coverage/jsonPathWalk.js'
import {
  loadLiveSchema,
  type LiveSchema,
  type SqlConn as CoverageConn,
  type SqlRow,
} from './schema-coverage/liveSchema.js'
import { migrationHead, schemaCheck } from './smoke/schemaCheck.js'
import { assertSmokeRules, captureSmokePreimage } from './smoke/smokeRules.js'
import type { SqlConn as AppConn } from './sqlConn.js'
import { loadZip3Population } from './transform/zip3Table.js'

export interface PipelineConn extends StreamConn {
  host: string
  query(sql: string, params?: readonly unknown[]): Promise<[unknown[], unknown]>
}

export type PackSink =
  | { kind: 's3'; s3: S3Client; bucket: string; kmsKeyId: string; putBody?: PutBody }
  | { kind: 'file'; outDir: string }

type PutBody = (key: string, body: Readable) => Promise<void>

export interface SanitizeOpts {
  runId: string
  asOf: Date
  /** `prod-clone` for the cloud pipeline, `local` for synthetic data on this machine. */
  source: PackSource
  mapPath: string
  determinationPath: string
  mysqldumpVersion: () => Promise<string>
  /** Lazy so `stopAfter: 'coverage'` never reads the secret. */
  getPepper: () => Promise<string>
  populations?: Record<string, number>
  stopAfter?: 'coverage' | 'preflight'
  /** Fixture pin. Production omits it. */
  addendumPin?: string | null
  sanitizerCommit: string
  clone: { id: string; kind: PackCloneKind }
  mysql: MysqlDumpTarget
  pack: PackSink
  spawnDump?: DumpSpawn
  /** Baked documents. Production loads them from the package root or the image paths. */
  documents?: ImageDocuments
  /** Called after the migration check and the coverage-gate column check both pass. */
  onSchemaChecked?: (documents: ImageDocuments) => Promise<void> | void
  /** Test-only page size. Production omits it and keeps the 5,000-row default. */
  pageSize?: number
  progress?: RunProgress
  /** Opens another connection to the same clone, for the parallel phases. Absent means one connection. */
  pool?: PoolOpts
}

/** Filled in as the steps run, so a failure part-way still reports what it reached. */
export interface SanitizeResult {
  jsonWalkMs: number
  smoke: 'pass' | 'fail' | 'not_run'
  packKey: string | null
  packSha256: string | null
  orphans?: OrphanTally[]
  jsonKeyDrops?: JsonKeyDrop[]
  edgeCases?: EdgeCaseColumn[]
  quarantineHashes?: QuarantineHash[]
  highShare?: EdgeCaseColumn[]
  scanMs?: number
}

function matchedColumnStop(documents: ImageDocuments, error: unknown): unknown {
  if (error instanceof SchemaStop && error.message === 'safe_column_unknown') {
    throw new SchemaStop('safe_column_unknown', {
      migrationHead: documents.migrations.head,
      migrationNames: 'match',
      safeColumns: 'mismatch',
    })
  }
  return error
}

function documentsFor(source: PackSource): ImageDocuments {
  if (source === 'local') return loadLocalDocuments(sanitizePackageRoot())
  return loadCloudDocuments()
}

async function assertAppliedMigrations(
  conn: PipelineConn,
  documents: ImageDocuments,
): Promise<void> {
  let rows: unknown
  try {
    const [selected] = await conn.query('SELECT `name`, `timestamp` FROM `typeorm_migrations`')
    rows = selected
  } catch (error) {
    const failed = error as { code?: string; errno?: number }
    if (failed.code === 'ER_NO_SUCH_TABLE' || failed.errno === 1146) {
      throw new SchemaStop('schema_mismatch', {
        migrationHead: 'unreadable',
        migrationNames: 'mismatch',
        safeColumns: 'unread',
      })
    }
    throw error
  }
  const live: MigrationRow[] = (rows as { name?: unknown; timestamp?: unknown }[]).map((row) => ({
    name: row.name === undefined || row.name === null ? '' : String(row.name),
    timestamp: row.timestamp === undefined || row.timestamp === null ? '' : String(row.timestamp),
  }))
  assertSchemaMatch(live, documents.migrations)
}

export function coverageOf(conn: PipelineConn): CoverageConn {
  return { query: (sql, params) => conn.query(sql, params ?? []) }
}

export function appOf(conn: PipelineConn): AppConn {
  return {
    host: conn.host,
    query: async (sql, params) => (await conn.query(sql, params))[0] as SqlRow[],
  }
}

async function transformAndCheck(
  conn: PipelineConn,
  opts: SanitizeOpts,
  schema: LiveSchema,
  loaded: LoadedClassification,
  result: SanitizeResult,
): Promise<void> {
  const head = await migrationHead(appOf(conn))
  const pepper = await opts.getPepper()
  const preimage = await captureSmokePreimage(appOf(conn), loaded.map, schema, 50)
  const written = await writePhases(
    coverageOf(conn),
    schema,
    loaded.map.entries,
    pepper,
    opts.runId,
    opts.asOf,
    opts.source,
    loaded.map.audit_resource_id ?? [],
    { pageSize: opts.pageSize, progress: opts.progress, pool: opts.pool },
  )
  result.orphans = written.orphans
  result.jsonKeyDrops = written.jsonKeyDrops
  await timed(
    'smoke',
    async () => {
      await assertSmokeRules({
        conn: appOf(conn),
        map: loaded.map,
        asOf: opts.asOf.toISOString(),
        populations: opts.populations ?? loadZip3Population().table,
        preimage,
        sampleLimit: 50,
      })
      await schemaCheck(appOf(conn), loaded.map, head)
    },
    opts.progress,
  )
  result.smoke = 'pass'
}

interface Destination {
  target: Partial<PackInput>
  name: (suffix: PackSuffix) => string
}

function destination(opts: SanitizeOpts): Destination {
  const sink = opts.pack
  if (sink.kind === 'file') {
    return {
      target: {
        putBody: fileSink(sink.outDir),
        keyFor: (suffix) => localPackName(opts.runId, suffix),
      },
      name: (suffix) => join(sink.outDir, localPackName(opts.runId, suffix)),
    }
  }
  return {
    target: { s3: sink.s3, bucket: sink.bucket, kmsKeyId: sink.kmsKeyId, putBody: sink.putBody },
    name: (suffix) => s3PackKey(opts.runId, suffix),
  }
}

async function pack(
  conn: PipelineConn,
  opts: SanitizeOpts,
  loaded: LoadedClassification,
  result: SanitizeResult,
): Promise<void> {
  const { target, name } = destination(opts)
  const manifest = await timed(
    'pack',
    () =>
      packDump({
        conn: appOf(conn),
        map: loaded.map,
        mapSha256: loaded.mapSha256,
        determinationPath: opts.determinationPath,
        smoke: result.smoke,
        runId: opts.runId,
        cloneId: opts.clone.id,
        cloneKind: opts.clone.kind,
        source: opts.source,
        asOf: opts.asOf.toISOString(),
        sanitizerCommit: opts.sanitizerCommit,
        mysql: opts.mysql,
        spawnDump: opts.spawnDump,
        orphans: result.orphans,
        edgeCases: result.edgeCases,
        quarantineHashes: result.quarantineHashes,
        phaseTimings: opts.progress?.tables,
        ...target,
      }),
    opts.progress,
  )
  result.packKey = name('sql.gz')
  result.packSha256 = manifest.sha256
}

/**
 * The shared body of a run: coverage gate, transforms, smoke checks, then the pack. It takes a
 * connection that is already open and already proven to be the right database. It opens no AWS
 * client and decides nothing about where the connection came from.
 */
export async function sanitizeConnection(
  conn: PipelineConn,
  opts: SanitizeOpts,
  result: SanitizeResult,
): Promise<void> {
  const progress = opts.progress
  const schema = await timed('schema', () => loadLiveSchema(coverageOf(conn)), progress)
  const loaded = await timed(
    'preflight',
    () =>
      preflight({
        runId: opts.runId,
        mapPath: opts.mapPath,
        determinationPath: opts.determinationPath,
        mysqldumpVersion: opts.mysqldumpVersion,
        source: opts.source,
      }),
    progress,
  )
  const documents = opts.documents ?? documentsFor(opts.source)
  await timed('schema', () => assertAppliedMigrations(conn, documents), progress)
  await timed(
    'coverage',
    async () => {
      try {
        coverageGate(
          schema,
          loaded.map.entries,
          loaded.map.safe_table_waivers ?? [],
          documents.columns,
        )
      } catch (error) {
        throw matchedColumnStop(documents, error)
      }
    },
    progress,
  )
  await opts.onSchemaChecked?.(documents)
  const walk = await timed(
    'json_walk',
    async () => {
      const found = await jsonPathWalk(conn, loaded.map.entries)
      await assertSafeJsonIds(conn, schema, loaded.map.entries)
      return found
    },
    progress,
  )
  result.jsonWalkMs = walk.jsonWalkMs
  if (opts.stopAfter === 'coverage') {
    await logCloneShape(coverageOf(conn)).catch(() => undefined)
    return
  }
  await scanAndWrite(conn, opts, schema, loaded, documents, result)
}

async function scanAndWrite(
  conn: PipelineConn,
  opts: SanitizeOpts,
  schema: LiveSchema,
  loaded: LoadedClassification,
  documents: ImageDocuments,
  result: SanitizeResult,
): Promise<void> {
  const pepper = await opts.getPepper()
  const ledger = new QuarantineLedger()
  const scanned = await timed(
    'scan',
    () =>
      runWithLedger(ledger, pepper, () =>
        scanBadValues({
          conn: { query: async (sql, params) => (await conn.query(sql, params))[0] },
          schema,
          entries: loaded.map.entries,
          pepper,
          ledger,
        }),
      ),
    opts.progress,
    (found) => found.columns.length,
  )
  result.scanMs = scanned.scanMs
  await scanClassB(coverageOf(conn), schema, loaded.map.entries)
  const publish = (): void => {
    const columns = ledger.columns()
    result.edgeCases = columns
    result.quarantineHashes = ledger.hashes()
    result.highShare = columns.filter((column) => column.high_share)
  }
  publish()
  if (opts.stopAfter === 'preflight') {
    await logCloneShape(coverageOf(conn)).catch(() => undefined)
    return
  }
  try {
    await runWithLedger(ledger, pepper, () => transformAndCheck(conn, opts, schema, loaded, result))
    publish()
    const beforeDump = await loadLiveSchema(coverageOf(conn))
    try {
      assertSafeColumns(
        beforeDump.columns.map((column) => ({ table: column.table, column: column.column })),
        documents.columns,
        loaded.map.entries,
      )
    } catch (error) {
      throw matchedColumnStop(documents, error)
    }
    await pack(conn, opts, loaded, result)
  } finally {
    await logCloneShape(coverageOf(conn)).catch(() => undefined)
  }
}
