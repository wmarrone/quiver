import type { MapEntry } from './map/mapSchema.js'
import type { PackSource } from './pack/packDump.js'
import type { LiveSchema, SqlConn } from './schema-coverage/liveSchema.js'
import { applyComposites } from './remap/composites.js'
import { applyPolymorphic } from './remap/polymorphic.js'
import { applyRemap } from './remap/applyRemap.js'
import { assignSurrogates } from './remap/assignSurrogates.js'
import { jsonPathRemap } from './remap/jsonPathRemap.js'
import { slugRemap } from './remap/slugRemap.js'
import { deleteRows } from './sql/deleteRows.js'
import { dropTriggers } from './sql/dropTriggers.js'
import { applySecretsNull } from './sql/secretsNull.js'
import { createWatermark } from './sql/watermark.js'
import { applyColumnWrites } from './transform/applyColumnWrites.js'
import { applyJsonWrites } from './transform/applyJsonWrites.js'

export async function writePhases(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  runId: string,
  asOf: Date,
  source: PackSource = 'prod-clone',
): Promise<void> {
  await createWatermark(conn, runId, source, asOf)
  await dropTriggers(conn, entries, runId)
  await deleteRows(conn, entries, runId)
  await assignSurrogates(conn, schema, entries, pepper, runId)
  await applyRemap(conn, schema, entries, runId)
  await slugRemap(conn, schema, entries, pepper, runId)
  await jsonPathRemap(conn, entries, pepper, runId)
  await applyPolymorphic(conn, entries, pepper, runId)
  await applyComposites(conn, entries, pepper, runId)
  await applyColumnWrites(conn, schema, entries, pepper, asOf, runId)
  await applyJsonWrites(conn, entries, pepper, asOf, runId)
  await applySecretsNull(conn, schema, [...entries], pepper, asOf, runId)
}
