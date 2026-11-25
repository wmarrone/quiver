import type { AuditResourceRule, MapEntry } from './map/mapSchema.js'
import type { PackSource } from './pack/packDump.js'
import type { LiveSchema, SqlConn } from './schema-coverage/liveSchema.js'
import { applyComposites } from './remap/composites.js'
import { applyPolymorphic } from './remap/polymorphic.js'
import { applyRemap } from './remap/applyRemap.js'
import type { OrphanTally } from './remap/orphanPolicy.js'
import { pepperSlugHash } from './remap/slugRemap.js'
import { assignSurrogates } from './remap/assignSurrogates.js'
import { jsonPathRemap } from './remap/jsonPathRemap.js'
import { slugRemap } from './remap/slugRemap.js'
import { editAppendOnlyConsent } from './sql/consentTriggers.js'
import { deleteRows } from './sql/deleteRows.js'
import { dropTriggers } from './sql/dropTriggers.js'
import { applySecretsNull } from './sql/secretsNull.js'
import { createWatermark } from './sql/watermark.js'
import { applyColumnWrites } from './transform/applyColumnWrites.js'
import { applyJsonWrites } from './transform/applyJsonWrites.js'
import type { JsonKeyDrop } from './schema-coverage/jsonDropWarning.js'
import { sealQuarantineOrder } from './badValues/currentLedger.js'
import { timed, type RunProgress } from './measure/progress.js'
import type { PoolOpts } from './parallel/pool.js'

export interface WriteOptions {
  /** Overrides the production page size. Tests use a handful of rows. */
  pageSize?: number
  progress?: RunProgress
  /** Extra connections for the table-by-table phases. Absent means one connection throughout. */
  pool?: PoolOpts
}

interface EditCtx {
  conn: SqlConn
  schema: LiveSchema
  entries: readonly MapEntry[]
  pepper: string
  runId: string
  asOf: Date
  source: PackSource
  auditRules: readonly AuditResourceRule[]
  pageSize?: number
  progress?: RunProgress
  pool?: PoolOpts
}

async function remapPhases(c: EditCtx): Promise<OrphanTally[]> {
  const { conn, schema, entries, pepper, runId, source, pageSize, progress, pool } = c
  await timed('delete_rows', () => deleteRows(conn, entries, runId), progress)
  await timed(
    'assign',
    () => assignSurrogates(conn, schema, entries, pepper, runId, pageSize, progress, pool),
    progress,
  )
  const remapped = await timed(
    'remap',
    () => applyRemap(conn, schema, entries, runId, source, progress, pool),
    progress,
    (rows) => rows.length,
  )
  const hash = pepperSlugHash(pepper)
  await timed(
    'slug_remap',
    () => slugRemap(conn, schema, entries, pepper, runId, hash, pageSize, progress),
    progress,
  )
  await timed(
    'json_path_remap',
    () => jsonPathRemap(conn, entries, pepper, runId, undefined, pageSize, progress),
    progress,
  )
  const polymorphic = await timed(
    'polymorphic',
    () => applyPolymorphic(conn, entries, pepper, runId, source, schema, c.auditRules),
    progress,
    (rows) => rows.length,
  )
  const composite = await timed(
    'composite',
    () => applyComposites(conn, entries, pepper, runId, hash, source, schema, pageSize, progress),
    progress,
    (rows) => rows.length,
  )
  return [...remapped, ...polymorphic, ...composite]
}

async function runEdits(
  c: EditCtx,
): Promise<{ tallies: OrphanTally[]; jsonKeyDrops: JsonKeyDrop[] }> {
  const { conn, schema, entries, pepper, runId, asOf, pageSize, progress, pool } = c
  const tallies = await remapPhases(c)
  await timed(
    'column_writes',
    () => applyColumnWrites(conn, schema, entries, pepper, asOf, runId, { pageSize, progress }),
    progress,
  )
  // Json writes run table by table on any worker, so what they first note is reported sorted.
  sealQuarantineOrder()
  const jsonKeyDrops = await timed(
    'json_writes',
    () => applyJsonWrites(conn, entries, pepper, asOf, runId, pageSize, progress, pool),
    progress,
    (rows) => rows.length,
  )
  await timed(
    'secrets_null',
    () => applySecretsNull(conn, schema, [...entries], pepper, asOf, runId),
    progress,
  )
  return { tallies, jsonKeyDrops }
}

export async function writePhases(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  asOf: Date,
  source: PackSource = 'prod-clone',
  auditRules: readonly AuditResourceRule[] = [],
  options?: WriteOptions,
): Promise<{ orphans: OrphanTally[]; jsonKeyDrops: JsonKeyDrop[] }> {
  await createWatermark(conn, runId, source, asOf)
  if (options?.progress !== undefined) options.progress.writesStartAt = new Date().toISOString()
  await dropTriggers(conn, entries, runId)
  let tallies: OrphanTally[] = []
  let jsonKeyDrops: JsonKeyDrop[] = []
  await editAppendOnlyConsent(conn, runId, async () => {
    const edited = await runEdits({
      conn,
      schema,
      entries,
      pepper,
      runId,
      asOf,
      source,
      auditRules,
      pageSize: options?.pageSize,
      progress: options?.progress,
      pool: options?.pool,
    })
    tallies = edited.tallies
    jsonKeyDrops = edited.jsonKeyDrops
  })
  return { orphans: tallies, jsonKeyDrops }
}
