import type { MapEntry } from '../map/mapSchema.js'
import { quoteIdent, type LiveSchema } from '../schema-coverage/liveSchema.js'
import { classifyDatetime, classifyDob, classifyJsonLeaf, dateText } from './classify.js'
import { QuarantineLedger, type EdgeCaseColumn, type QuarantineHash } from './ledger.js'

export interface ScanQuery {
  query(sql: string, params?: unknown[]): Promise<unknown[]>
}

export interface ScanResult {
  columns: EdgeCaseColumn[]
  hashes: QuarantineHash[]
  scanMs: number
  highShare: EdgeCaseColumn[]
}

interface ScanPath {
  path: string
  kind: 'scrub' | 'dob' | 'numeric'
}

interface ScanColumn {
  table: string
  column: string
  kind: 'dob' | 'datetime' | 'json'
  paths: readonly ScanPath[]
}

function rowValue(row: unknown): { id: string; value: unknown } | undefined {
  if (row === null || typeof row !== 'object') return undefined
  const record = row as { id?: unknown; value?: unknown }
  if (record.id === undefined) return undefined
  return { id: String(record.id), value: record.value }
}

function columnsToScan(schema: LiveSchema, entries: readonly MapEntry[]): ScanColumn[] {
  const found: ScanColumn[] = []
  const seen = new Set<string>()
  const jsonPaths = new Map<string, { table: string; column: string; paths: ScanPath[] }>()
  const add = (column: ScanColumn): void => {
    const key = `${column.kind}\u0000${column.table}\u0000${column.column}`
    if (seen.has(key)) return
    seen.add(key)
    found.push(column)
  }
  for (const entry of entries) {
    if (entry.generalize === 'dob_month_cap90' && entry.column !== undefined) {
      add({ table: entry.table, column: entry.column, kind: 'dob', paths: [] })
    }
    const jsonKind =
      entry.action === 'scrub_fake'
        ? 'scrub'
        : entry.generalize === 'dob_month_cap90' && entry.path !== undefined
          ? 'dob'
          : entry.shape === 'numeric_object'
            ? 'numeric'
            : undefined
    if (jsonKind !== undefined && entry.path !== undefined) {
      const column = entry.path.split(/[.[]/)[0] as string
      const key = `${entry.table}\u0000${column}`
      const row = jsonPaths.get(key) ?? { table: entry.table, column, paths: [] }
      row.paths.push({ path: entry.path, kind: jsonKind })
      jsonPaths.set(key, row)
    }
    if (entry.column === undefined) continue
    const live = schema.columns.find(
      (column) => column.table === entry.table && column.column === entry.column,
    )
    const type = live?.dataType ?? ''
    if (
      (type === 'datetime' || type === 'timestamp') &&
      entry.action !== 'keep' &&
      entry.action !== 'delete_rows'
    ) {
      add({ table: entry.table, column: entry.column, kind: 'datetime', paths: [] })
    }
  }
  for (const row of jsonPaths.values()) {
    if (row.column !== '') add({ ...row, kind: 'json' })
  }
  return found
}

export function checkableColumns(
  schema: LiveSchema,
  entries: readonly MapEntry[],
): { table: string; column: string }[] {
  return columnsToScan(schema, entries).map((column) => ({
    table: column.table,
    column: column.column,
  }))
}

async function nonNullCount(conn: ScanQuery, table: string, column: string): Promise<number> {
  const rows = await conn.query(
    `SELECT COUNT(*) AS n FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} IS NOT NULL /* bad-value-scan */`,
  )
  const first = rows[0] as { n?: unknown } | undefined
  const count = Number(first?.n ?? 0)
  return Number.isFinite(count) ? count : 0
}

function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function noteLeaf(
  ledger: QuarantineLedger,
  table: string,
  column: string,
  leaf: unknown,
  id: string,
  pepper: string,
  action: 'blanked_to_null' | 'json_key_dropped',
): void {
  if (classifyJsonLeaf(leaf) === null) return
  ledger.note({
    table,
    column,
    reason: 'json_value_unreadable',
    action,
    where: 'preflight',
    originalId: id,
    pepper,
  })
}

function noteDob(
  ledger: QuarantineLedger,
  table: string,
  column: string,
  leaf: unknown,
  id: string,
  pepper: string,
): void {
  if (typeof leaf !== 'string') return
  const reason = classifyDob(leaf)
  if (reason === null) return
  ledger.note({
    table,
    column,
    reason,
    action: 'blanked_to_null',
    where: 'preflight',
    originalId: id,
    pepper,
  })
}

function noteNumeric(
  ledger: QuarantineLedger,
  table: string,
  column: string,
  node: unknown,
  id: string,
  pepper: string,
): void {
  if (node === null || typeof node !== 'object') return
  const children = Array.isArray(node) ? node : Object.values(node as Record<string, unknown>)
  for (const child of children) {
    if (typeof child === 'number' && Number.isFinite(child)) continue
    if (
      Array.isArray(child) &&
      child.every((item) => typeof item === 'number' && Number.isFinite(item))
    )
      continue
    ledger.note({
      table,
      column,
      reason: 'json_value_unreadable',
      action: 'json_key_dropped',
      where: 'preflight',
      originalId: id,
      pepper,
    })
  }
}

/** Walk scrub, date-of-birth, and numeric-object paths. A kept number elsewhere is not a blank. */
function noteJson(
  ledger: QuarantineLedger,
  table: string,
  column: string,
  value: unknown,
  id: string,
  pepper: string,
  paths: readonly ScanPath[],
): void {
  const kinds = new Map(paths.map((item) => [item.path, item.kind]))
  const walk = (node: unknown, path: string): void => {
    const kind = kinds.get(path)
    if (kind === 'scrub') {
      noteLeaf(ledger, table, column, node, id, pepper, 'blanked_to_null')
      return
    }
    if (kind === 'dob') {
      noteDob(ledger, table, column, node, id, pepper)
      return
    }
    if (kind === 'numeric') {
      noteNumeric(ledger, table, column, node, id, pepper)
      return
    }
    if (Array.isArray(node)) {
      const next = path.endsWith('[]') ? path : `${path}[]`
      for (const item of node) walk(item, next)
      return
    }
    if (node !== null && typeof node === 'object') {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        walk(child, `${path}.${key}`)
      }
    }
  }
  walk(parsed(value), column)
}

function noteRows(
  ledger: QuarantineLedger,
  column: ScanColumn,
  rows: unknown[],
  pepper: string,
  nonNull: number,
): void {
  for (const raw of rows) {
    const row = rowValue(raw)
    if (row === undefined || row.value == null) continue
    if (column.kind === 'json') {
      noteJson(ledger, column.table, column.column, row.value, row.id, pepper, column.paths)
      continue
    }
    const reason =
      column.kind === 'dob'
        ? classifyDob(
            row.value instanceof Date ? (dateText(row.value) ?? 'not-a-date') : String(row.value),
          )
        : classifyDatetime(row.value)
    if (reason === null) continue
    ledger.note({
      table: column.table,
      column: column.column,
      reason,
      action: 'blanked_to_null',
      where: 'preflight',
      originalId: row.id,
      pepper,
      nonNull,
    })
  }
}

async function scanColumn(
  conn: ScanQuery,
  column: ScanColumn,
  ledger: QuarantineLedger,
  pepper: string,
): Promise<void> {
  const nonNull = await nonNullCount(conn, column.table, column.column)
  const page = 500
  let after = '0'
  for (;;) {
    const rows = await conn.query(
      `SELECT \`id\` AS id, ${quoteIdent(column.column)} AS value FROM ${quoteIdent(column.table)} WHERE \`id\` > ? ORDER BY \`id\` LIMIT ${page} /* bad-value-scan */`,
      [after],
    )
    noteRows(ledger, column, rows, pepper, nonNull)
    if (rows.length < page) break
    const last = rowValue(rows[rows.length - 1])
    if (last === undefined) break
    after = last.id
  }
  ledger.setNonNull(column.table, column.column, nonNull)
  finishColumn(ledger, column, nonNull)
}

function finishColumn(ledger: QuarantineLedger, column: ScanColumn, nonNull: number): void {
  const noted = ledger
    .columns()
    .some(
      (item) =>
        item.table === column.table && item.column === column.column && item.rows_affected > 0,
    )
  if (noted) return
  const reasonForKind =
    column.kind === 'datetime'
      ? 'datetime_unreadable'
      : column.kind === 'json'
        ? 'json_value_unreadable'
        : 'dob_unreadable'
  ledger.observe(column.table, column.column, reasonForKind, nonNull)
}

/**
 * Read-only scan of mapped date and JSON values. A bad value is counted. It does not throw.
 * Class B stops stay in their own checks.
 */
export async function scanBadValues(input: {
  conn: ScanQuery
  schema: LiveSchema
  entries: readonly MapEntry[]
  pepper: string
  ledger?: QuarantineLedger
}): Promise<ScanResult> {
  const started = Date.now()
  const ledger = input.ledger ?? new QuarantineLedger()
  for (const column of columnsToScan(input.schema, input.entries)) {
    await scanColumn(input.conn, column, ledger, input.pepper)
  }
  const columns = ledger.columns()
  return {
    columns,
    hashes: ledger.hashes(),
    scanMs: Date.now() - started,
    highShare: columns.filter((column) => column.high_share),
  }
}
