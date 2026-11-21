import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import { quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { assertWatermark } from './watermark.js'

export function deleteRowTables(entries: readonly MapEntry[]): string[] {
  const tables: string[] = []
  for (const entry of entries) {
    if (entry.action !== 'delete_rows') continue
    if (entry.column !== undefined || entry.path !== undefined) continue
    tables.push(entry.table)
  }
  return tables
}

export async function deleteRows(
  conn: SqlConn,
  entries: readonly MapEntry[],
  runId: string,
): Promise<void> {
  await assertWatermark(conn, runId)
  logInfo('delete rows', { tables: deleteRowTables(entries).length })
  for (const table of deleteRowTables(entries)) {
    await conn.query(`DELETE FROM ${quoteIdent(table)}`)
  }
}
