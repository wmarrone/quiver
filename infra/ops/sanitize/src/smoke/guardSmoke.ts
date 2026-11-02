import type { MapEntry } from '../map/mapSchema.js'
import { quoteIdent } from '../ident.js'
import { asRow, cellText, type SqlConn } from '../sqlConn.js'
import { matchesFakeFormat } from './fakeFormatRegex.js'
import { SmokeFailure } from './smokeFailure.js'

function fail(table: string, column: string, count: number): never {
  throw new SmokeFailure(`smoke fail ${table}.${column} count=${count}`)
}

export async function assertMinCount(conn: SqlConn, entry: MapEntry): Promise<void> {
  const column = entry.column
  if (!column) return
  const rows = await conn.query(
    `SELECT ${quoteIdent(column)} AS v, COUNT(*) AS n FROM ${quoteIdent(entry.table)} GROUP BY ${quoteIdent(column)}`,
  )
  let bad = 0
  for (const row of rows) {
    const record = asRow(row)
    const count = Number(record.n)
    const value = cellText(record.v)
    if (count >= 5 || value === null || value === '') continue
    if (!matchesFakeFormat('opaque', value)) bad += 1
  }
  if (bad > 0) fail(entry.table, column, bad)
}

function violatesRedact(value: string): boolean {
  if (value.length > 200) return true
  if (/\S+@\S+/.test(value)) return true
  if (/https?:\/\/\S*\?/i.test(value)) return true
  if (/\d{6,}/.test(value)) return true
  return /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(value)
}

export async function assertRedacted(conn: SqlConn, entry: MapEntry): Promise<void> {
  const column = entry.column
  if (!column) return
  const rows = await conn.query(
    `SELECT ${quoteIdent(column)} AS v FROM ${quoteIdent(entry.table)} WHERE ${quoteIdent(column)} IS NOT NULL`,
  )
  let bad = 0
  for (const row of rows) {
    const value = cellText(asRow(row).v)
    if (value !== null && violatesRedact(value)) bad += 1
  }
  if (bad > 0) fail(entry.table, column, bad)
}

export async function assertGuards(conn: SqlConn, entries: readonly MapEntry[]): Promise<void> {
  for (const entry of entries) {
    if (entry.guard === 'min_count_5_or_fake') await assertMinCount(conn, entry)
    if (entry.guard === 'redact_error_line_200') await assertRedacted(conn, entry)
  }
}
