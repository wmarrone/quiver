import type { MapEntry } from '../map/mapSchema.js'
import { parseJsonCell } from '../schema-coverage/jsonPathWalk.js'
import { guardLeaf } from './guardLeaf.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { eachPage, sameText, writeChanged, type PageCtx } from './columnPages.js'
import { replaceRareInSql } from './rareValues.js'

const JSON_DOCUMENT_GUARDS = new Set([
  'errors_summary_counts',
  'open_map_scalars_or_short_codes',
  'vcp_monthly_override_map',
  'option_weights_number_map',
  'subscales_number_map',
  'plain_path_segments',
])

function guardValue(guard: string, value: unknown): unknown {
  return guardLeaf(guard, value, null)
}

function storedGuard(guard: string, value: unknown): unknown {
  const next = guardValue(guard, value)
  return next !== null && typeof next === 'object' ? JSON.stringify(next) : next
}

export async function guardColumn(
  conn: SqlConn,
  entry: MapEntry & { column: string; guard: string },
  pepper: string,
  maxLength: number | null,
  ctx: PageCtx,
): Promise<void> {
  if (entry.guard === 'min_count_5_or_fake') {
    await replaceRareInSql(conn, { table: entry.table, column: entry.column, pepper, maxLength })
    return
  }
  const guard = entry.guard
  const asJson = JSON_DOCUMENT_GUARDS.has(guard)
  await eachPage(
    conn,
    { table: entry.table, column: entry.column, jsonText: asJson },
    ctx,
    async (page) => {
      const changed = page
        .map((row) => {
          const value = asJson ? parseJsonCell(row.value, entry.table, entry.column) : row.value
          return { id: row.id, value: storedGuard(guard, value), current: value }
        })
        .filter((row) => !sameText(row.current, row.value))
        .map((row) => ({ id: row.id, value: row.value }))
      await writeChanged(conn, entry.table, entry.column, changed)
    },
  )
}
