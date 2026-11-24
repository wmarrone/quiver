import { noteQuarantine } from '../badValues/currentLedger.js'
import type { MapEntry } from '../map/mapSchema.js'
import { idText, queryRows, quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { checkNumericObject, valueAtColumnPath } from '../schema-coverage/numericObject.js'
import {
  jsonColumnText,
  numericChildCovered,
  parentColumn,
  unparseableBecomesNull,
} from '../schema-coverage/jsonPathWalk.js'
import { dropUnmappedColumns } from '../schema-coverage/dropUnmapped.js'
import type { JsonKeyDrop } from '../schema-coverage/jsonDropWarning.js'
import { isSafeTable } from '../schema-coverage/tableClass.js'
import { logInfo } from '../log.js'
import { assertWatermark } from '../sql/watermark.js'
import { relativeSegments, rewriteAtPath } from '../remap/jsonPathRemap.js'
import { generalizeDob } from './generalizeDob.js'
import { generalizeZip } from './generalizeZip.js'
import { guardLeaf } from './guardLeaf.js'
import { renderFake } from './fakeFormats.js'
import { loadZip3Population } from './zip3Table.js'

const PAGE = 5000

export const SUBSCALE_SQL = `SELECT r.\`id\` AS id, ${jsonColumnText('d.`schema`')} AS \`schema\`
  FROM \`workflow_response\` r
  INNER JOIN \`workflow_assignment_item\` i ON i.\`id\` = r.\`workflow_assignment_item_id\`
  INNER JOIN \`workflow_definition\` d ON d.\`id\` = i.\`workflow_definition_id\``

interface WriteCtx {
  pepper: string
  asOf: string
  populations: Record<string, number>
  subscales: Map<string, string[]>
  rowId: string
}

export function pathNeedsWrite(entry: MapEntry): boolean {
  if (entry.path === undefined) return false
  if (entry.action === 'scrub_fake' || entry.action === 'secrets_null') return true
  return entry.generalize !== undefined || entry.guard !== undefined
}

function groupPaths(entries: readonly MapEntry[]): Map<string, MapEntry[]> {
  const groups = new Map<string, MapEntry[]>()
  for (const entry of entries) {
    if (isSafeTable(entries, entry.table)) continue
    if (!pathNeedsWrite(entry) || entry.path === undefined) continue
    const key = `${entry.table}\u0000${parentColumn(entry.path)}`
    const list = groups.get(key) ?? []
    list.push(entry)
    groups.set(key, list)
  }
  return groups
}

function collectNames(node: unknown, names: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectNames(item, names)
    return
  }
  if (node === null || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  if (Array.isArray(record.subscales)) {
    for (const scale of record.subscales) {
      if (
        scale !== null &&
        typeof scale === 'object' &&
        typeof (scale as { name?: unknown }).name === 'string'
      ) {
        names.push((scale as { name: string }).name)
      }
    }
  }
  for (const child of Object.values(record)) collectNames(child, names)
}

export function subscaleNames(schema: unknown): string[] {
  const names: string[] = []
  collectNames(schema, names)
  return names
}

export function subscaleKeysFromRows(
  rows: readonly { id: unknown; schema: unknown }[],
): Map<string, string[]> {
  const keys = new Map<string, string[]>()
  for (const row of rows) {
    const raw = row.schema
    const schema = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    keys.set(idText(row.id), subscaleNames(schema))
  }
  return keys
}

export async function loadSubscaleKeys(conn: SqlConn): Promise<Map<string, string[]>> {
  const rows = await queryRows(conn, SUBSCALE_SQL)
  return subscaleKeysFromRows(rows.map((row) => ({ id: row.id, schema: row.schema })))
}

function parseDoc(value: unknown, label: string): unknown {
  if (typeof value !== 'string' && !(value instanceof Uint8Array)) return value
  const text = value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : value
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new Error(`unparseable json ${label}`)
  }
}

function scrubLeaf(entry: MapEntry, pepper: string, leaf: unknown, rowId: string): unknown {
  const label = `${entry.table}.${String(entry.path)}`
  if (leaf === null) return null
  if (typeof leaf !== 'string') {
    noteQuarantine({
      table: entry.table,
      column: parentColumn(entry.path ?? ''),
      reason: 'json_value_unreadable',
      action: 'blanked_to_null',
      where: 'write',
      originalId: rowId,
    })
    return null
  }
  if (leaf === '') return ''
  if (entry.fake_format === undefined) throw new Error(`scrub_fake missing format ${label}`)
  return renderFake({
    format: entry.fake_format,
    pepper,
    table: entry.table,
    column: String(entry.path),
    value: leaf,
  })
}

function generalizeLeaf(
  entry: MapEntry,
  leaf: unknown,
  asOf: string,
  populations: Record<string, number>,
): unknown {
  const text = leaf == null ? null : String(leaf)
  if (entry.generalize === 'dob_month_cap90') return generalizeDob(text, asOf)
  if (entry.generalize === 'zip3_min_pop') return generalizeZip(text, null, populations)
  throw new Error(
    `unknown generalize ${String(entry.generalize)} ${entry.table}.${String(entry.path)}`,
  )
}

/** A nested path applies only when this document can hold it. Other JSON values are written back. */
function pathFitsDocument(doc: unknown, path: string): boolean {
  const head = relativeSegments(path)[0]
  if (head === undefined) return true
  if (head.name === '' && head.array) return Array.isArray(doc)
  return doc !== null && typeof doc === 'object' && !Array.isArray(doc)
}

function visitLeaf(entry: MapEntry, leaf: unknown, ctx: WriteCtx): unknown {
  if (entry.action === 'secrets_null') return null
  if (entry.action === 'scrub_fake') return scrubLeaf(entry, ctx.pepper, leaf, ctx.rowId)
  if (entry.generalize !== undefined) return generalizeLeaf(entry, leaf, ctx.asOf, ctx.populations)
  if (entry.guard === undefined)
    throw new Error(`path write has no action ${entry.table}.${entry.path ?? ''}`)
  const keys =
    entry.guard === 'subscales_number_map' ? (ctx.subscales.get(ctx.rowId) ?? null) : null
  return guardLeaf(entry.guard, leaf, keys)
}

async function rewriteColumn(
  conn: SqlConn,
  table: string,
  column: string,
  entries: readonly MapEntry[],
  ctx: WriteCtx,
): Promise<void> {
  const tableSql = quoteIdent(table)
  const columnSql = quoteIdent(column)
  let after = '0'
  for (;;) {
    const rows = await queryRows(
      conn,
      `SELECT \`id\` AS id, ${jsonColumnText(columnSql)} AS doc FROM ${tableSql} WHERE \`id\` > ? AND ${columnSql} IS NOT NULL ORDER BY \`id\` LIMIT ${PAGE}`,
      [after],
    )
    for (const row of rows) {
      const id = idText(row.id)
      let doc: unknown
      try {
        doc = parseDoc(row.doc, `${table}.${column}`)
      } catch (error) {
        if (!unparseableBecomesNull(table, column)) throw error
        await conn.query(`UPDATE ${tableSql} SET ${columnSql} = NULL WHERE \`id\` = ?`, [id])
        continue
      }
      for (const entry of entries) {
        const path = String(entry.path)
        if (!pathFitsDocument(doc, path)) continue
        const label = `${entry.table}.${path}`
        doc = rewriteAtPath(
          doc,
          path,
          (leaf) => visitLeaf(entry, leaf, { ...ctx, rowId: id }),
          label,
        )
      }
      await conn.query(`UPDATE ${tableSql} SET ${columnSql} = CAST(? AS JSON) WHERE \`id\` = ?`, [
        JSON.stringify(doc),
        id,
      ])
    }
    const last = rows[rows.length - 1]
    if (last === undefined || rows.length < PAGE) return
    after = idText(last.id)
  }
}

async function enforceOneNumericObject(
  conn: SqlConn,
  entries: readonly MapEntry[],
  entry: MapEntry & { path: string },
): Promise<void> {
  const column = parentColumn(entry.path)
  const tableSql = quoteIdent(entry.table)
  const columnSql = quoteIdent(column)
  let after = '0'
  for (;;) {
    const rows = await queryRows(
      conn,
      `SELECT \`id\` AS id, ${jsonColumnText(columnSql)} AS doc FROM ${tableSql} WHERE \`id\` > ? AND ${columnSql} IS NOT NULL ORDER BY \`id\` LIMIT ${PAGE}`,
      [after],
    )
    for (const row of rows) {
      const doc = parseDoc(row.doc, `${entry.table}.${column}`)
      const target = valueAtColumnPath(doc, column, entry.path)
      if (target === undefined) continue
      checkNumericObject(
        target,
        entry.table,
        entry.path,
        (key) => numericChildCovered(entries, entry.table, entry.path, key),
        () =>
          noteQuarantine({
            table: entry.table,
            column,
            reason: 'json_value_unreadable',
            action: 'json_key_dropped',
            where: 'write',
            originalId: idText(row.id),
          }),
      )
      await conn.query(`UPDATE ${tableSql} SET ${columnSql} = CAST(? AS JSON) WHERE \`id\` = ?`, [
        JSON.stringify(doc),
        idText(row.id),
      ])
    }
    const last = rows[rows.length - 1]
    if (last === undefined || rows.length < PAGE) return
    after = idText(last.id)
  }
}

/** Shape entries are enforced on a safe table. A safe table with no shape is left alone. */
export function numericObjectTargets(
  entries: readonly MapEntry[],
): Array<MapEntry & { path: string }> {
  return entries.flatMap((entry) => {
    if (entry.shape !== 'numeric_object' || entry.path === undefined) return []
    return [{ ...entry, path: entry.path }]
  })
}

async function enforceNumericObjects(conn: SqlConn, entries: readonly MapEntry[]): Promise<void> {
  for (const entry of numericObjectTargets(entries)) {
    await enforceOneNumericObject(conn, entries, entry)
  }
}

export async function applyJsonWrites(
  conn: SqlConn,
  entries: readonly MapEntry[],
  pepper: string,
  asOf: Date,
  runId: string,
): Promise<JsonKeyDrop[]> {
  await assertWatermark(conn, runId)
  logInfo('json path writes')
  const groups = groupPaths(entries)
  const needsKeys =
    groups.size === 0
      ? false
      : entries.some((entry) => entry.path !== undefined && entry.guard === 'subscales_number_map')
  const subscales = needsKeys ? await loadSubscaleKeys(conn) : new Map<string, string[]>()
  const needsZip = entries.some(
    (entry) => entry.path !== undefined && entry.generalize === 'zip3_min_pop',
  )
  const ctx: WriteCtx = {
    pepper,
    asOf: asOf.toISOString().slice(0, 10),
    populations: needsZip ? loadZip3Population().table : {},
    subscales,
    rowId: '',
  }
  for (const [key, group] of groups) {
    const splitAt = key.indexOf('\u0000')
    await rewriteColumn(conn, key.slice(0, splitAt), key.slice(splitAt + 1), group, ctx)
  }
  await enforceNumericObjects(conn, entries)
  return dropUnmappedColumns(conn, entries)
}
