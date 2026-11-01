import type { MapEntry } from '../map/mapSchema.js'
import { isSafeTable } from '../schema-coverage/tableClass.js'
import { quoteIdent } from '../ident.js'
import { asRow, type SqlConn } from '../sqlConn.js'
import { jsonColumnText, parentColumn } from '../schema-coverage/jsonPathWalk.js'
import { rewriteAtPath } from '../remap/jsonPathRemap.js'
import { matchesFakeFormat } from './fakeFormatRegex.js'
import { SmokeFailure } from './smokeFailure.js'
import { guardLeaf } from '../transform/guardLeaf.js'
import { SUBSCALE_SQL, pathNeedsWrite, subscaleKeysFromRows } from '../transform/applyJsonWrites.js'

function fail(where: string, count: number): never {
  throw new SmokeFailure(`smoke fail ${where} count=${count}`)
}

function parseDoc(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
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

function leafBad(entry: MapEntry, leaf: unknown, keys: readonly string[] | null): boolean {
  if (entry.action === 'secrets_null') return leaf !== null
  if (entry.action === 'scrub_fake') {
    if (leaf === null || leaf === '') return false
    if (typeof leaf !== 'string' || entry.fake_format === undefined) return true
    return !matchesFakeFormat(entry.fake_format, leaf)
  }
  if (entry.guard === undefined) return false
  const allowed = entry.guard === 'subscales_number_map' ? keys : null
  return JSON.stringify(leaf) !== JSON.stringify(guardLeaf(entry.guard, leaf, allowed))
}

function assertDoc(
  doc: unknown,
  entries: readonly MapEntry[],
  keysForRow: Map<string, string[]>,
  rowId: string,
): void {
  for (const entry of entries) {
    const path = entry.path ?? ''
    const keys = keysForRow.get(rowId) ?? null
    let bad = 0
    rewriteAtPath(
      doc,
      path,
      (leaf) => {
        if (leafBad(entry, leaf, keys)) bad += 1
        return leaf
      },
      `${entry.table}.${path}`,
    )
    if (bad > 0) fail(`${entry.table}.${path}`, bad)
  }
}

async function subscaleKeys(
  conn: SqlConn,
  entries: readonly MapEntry[],
): Promise<Map<string, string[]>> {
  const needs = entries.some(
    (entry) => entry.path !== undefined && entry.guard === 'subscales_number_map',
  )
  if (!needs) return new Map()
  const rows = await conn.query(SUBSCALE_SQL)
  return subscaleKeysFromRows(rows.map((row) => ({ id: asRow(row).id, schema: asRow(row).schema })))
}

export async function assertPathActions(
  conn: SqlConn,
  entries: readonly MapEntry[],
): Promise<void> {
  const groups = groupPaths(entries)
  if (groups.size === 0) return
  const keys = await subscaleKeys(conn, entries)
  for (const [groupKey, group] of groups) {
    const splitAt = groupKey.indexOf('\u0000')
    const tableSql = quoteIdent(groupKey.slice(0, splitAt))
    const columnSql = quoteIdent(groupKey.slice(splitAt + 1))
    const rows = await conn.query(
      `SELECT \`id\` AS id, ${jsonColumnText(columnSql)} AS doc FROM ${tableSql} WHERE ${columnSql} IS NOT NULL`,
    )
    for (const row of rows) {
      const record = asRow(row)
      const id = String(record.id ?? '')
      assertDoc(parseDoc(record.doc), group, keys, id)
    }
  }
}
