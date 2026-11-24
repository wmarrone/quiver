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

async function runEdits(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  asOf: Date,
  source: PackSource,
  auditRules: readonly AuditResourceRule[],
): Promise<{ tallies: OrphanTally[]; jsonKeyDrops: JsonKeyDrop[] }> {
  await deleteRows(conn, entries, runId)
  await assignSurrogates(conn, schema, entries, pepper, runId)
  const remapped = await applyRemap(conn, schema, entries, runId, source)
  await slugRemap(conn, schema, entries, pepper, runId)
  await jsonPathRemap(conn, entries, pepper, runId)
  const polymorphic = await applyPolymorphic(
    conn,
    entries,
    pepper,
    runId,
    source,
    schema,
    auditRules,
  )
  const composite = await applyComposites(
    conn,
    entries,
    pepper,
    runId,
    pepperSlugHash(pepper),
    source,
    schema,
  )
  await applyColumnWrites(conn, schema, entries, pepper, asOf, runId)
  const jsonKeyDrops = await applyJsonWrites(conn, entries, pepper, asOf, runId)
  await applySecretsNull(conn, schema, [...entries], pepper, asOf, runId)
  return { tallies: [...remapped, ...polymorphic, ...composite], jsonKeyDrops }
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
): Promise<{ orphans: OrphanTally[]; jsonKeyDrops: JsonKeyDrop[] }> {
  await createWatermark(conn, runId, source, asOf)
  await dropTriggers(conn, entries, runId)
  let tallies: OrphanTally[] = []
  let jsonKeyDrops: JsonKeyDrop[] = []
  await editAppendOnlyConsent(conn, runId, async () => {
    const edited = await runEdits(conn, schema, entries, pepper, runId, asOf, source, auditRules)
    tallies = edited.tallies
    jsonKeyDrops = edited.jsonKeyDrops
  })
  return { orphans: tallies, jsonKeyDrops }
}
