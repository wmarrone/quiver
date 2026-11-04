import type { MapEntry } from '../map/mapSchema.js'
import { logInfo } from '../log.js'
import {
  quoteIdent,
  queryRows,
  mapTriggerRow,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { deleteRowTables } from './deleteRows.js'
import { assertWatermark } from './watermark.js'

const TRIGGER_SQL = `SELECT TRIGGER_NAME AS trigger_name, EVENT_OBJECT_TABLE AS table_name
  FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()`

export async function dropTriggers(
  conn: SqlConn,
  entries: readonly MapEntry[],
  runId: string,
): Promise<number> {
  await assertWatermark(conn, runId)
  const tables = new Set(deleteRowTables(entries))
  const triggers = (await queryRows(conn, TRIGGER_SQL)).map(mapTriggerRow)
  let dropped = 0
  for (const trigger of triggers) {
    if (!tables.has(trigger.table)) continue
    await conn.query(`DROP TRIGGER IF EXISTS ${quoteIdent(trigger.name)}`)
    dropped += 1
  }
  logInfo('drop triggers', { dropped })
  return dropped
}
