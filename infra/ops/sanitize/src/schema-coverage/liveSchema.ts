import { logInfo } from '../log.js'

export interface SqlRow {
  [key: string]: unknown
}

export interface SqlConn {
  query(sql: string, params?: unknown[]): Promise<[unknown, unknown]>
}

export interface LiveColumn {
  table: string
  column: string
  dataType: string
  columnType: string
  characterMaximumLength: number | null
  extra: string
  nullable: boolean
  columnKey: string
}

export interface LiveIndex {
  table: string
  indexName: string
  column: string
  nonUnique: boolean
  seq: number
}

export interface LiveForeignKey {
  table: string
  column: string
  referencedTable: string
  referencedColumn: string
}

export interface LiveTrigger {
  name: string
  table: string
}

export interface LiveSchema {
  columns: LiveColumn[]
  indexes: LiveIndex[]
  foreignKeys: LiveForeignKey[]
  triggers: LiveTrigger[]
}

export function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`refusing identifier ${name}`)
  }
  return `\`${name}\``
}

export async function queryRows(
  conn: SqlConn,
  sql: string,
  params: unknown[] = [],
): Promise<SqlRow[]> {
  const [rows] = await conn.query(sql, params)
  if (!Array.isArray(rows)) return []
  return rows as SqlRow[]
}

export function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
    return String(value)
  }
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8')
  throw new Error('expected a scalar')
}

export function idText(value: unknown): string {
  const text = textOf(value).trim()
  if (!/^-?\d+$/.test(text)) throw new Error('expected an integer id')
  return text
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'number' ? value : Number(textOf(value))
  return Number.isFinite(parsed) ? parsed : null
}

export function mapColumnRow(row: SqlRow): LiveColumn {
  return {
    table: textOf(row.table_name),
    column: textOf(row.column_name),
    dataType: textOf(row.data_type).toLowerCase(),
    columnType: textOf(row.column_type).toLowerCase(),
    characterMaximumLength: numberOrNull(row.character_maximum_length),
    extra: textOf(row.extra),
    nullable: textOf(row.is_nullable).toUpperCase() === 'YES',
    columnKey: row.column_key == null ? '' : textOf(row.column_key),
  }
}

export function mapIndexRow(row: SqlRow): LiveIndex {
  return {
    table: textOf(row.table_name),
    indexName: textOf(row.index_name),
    column: textOf(row.column_name),
    nonUnique: Number(textOf(row.non_unique)) !== 0,
    seq: numberOrNull(row.seq_in_index) ?? 0,
  }
}

export function mapForeignKeyRow(row: SqlRow): LiveForeignKey {
  return {
    table: textOf(row.table_name),
    column: textOf(row.column_name),
    referencedTable: textOf(row.referenced_table_name),
    referencedColumn: textOf(row.referenced_column_name),
  }
}

export function mapTriggerRow(row: SqlRow): LiveTrigger {
  return { name: textOf(row.trigger_name), table: textOf(row.table_name) }
}

const COLUMN_SQL = `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
  DATA_TYPE AS data_type, COLUMN_TYPE AS column_type,
  CHARACTER_MAXIMUM_LENGTH AS character_maximum_length, EXTRA AS extra,
  IS_NULLABLE AS is_nullable, COLUMN_KEY AS column_key
  FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`

const INDEX_SQL = `SELECT TABLE_NAME AS table_name, INDEX_NAME AS index_name,
  COLUMN_NAME AS column_name, NON_UNIQUE AS non_unique, SEQ_IN_INDEX AS seq_in_index
  FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE()`

const FOREIGN_SQL = `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
  REFERENCED_TABLE_NAME AS referenced_table_name,
  REFERENCED_COLUMN_NAME AS referenced_column_name
  FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
  WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL`

const TRIGGER_SQL = `SELECT TRIGGER_NAME AS trigger_name, EVENT_OBJECT_TABLE AS table_name
  FROM INFORMATION_SCHEMA.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()`

export async function loadLiveSchema(conn: SqlConn): Promise<LiveSchema> {
  logInfo('load live schema')
  const [columns, indexes, foreignKeys, triggers] = await Promise.all([
    queryRows(conn, COLUMN_SQL),
    queryRows(conn, INDEX_SQL),
    queryRows(conn, FOREIGN_SQL),
    queryRows(conn, TRIGGER_SQL),
  ])
  return {
    columns: columns.map(mapColumnRow),
    indexes: indexes.map(mapIndexRow),
    foreignKeys: foreignKeys.map(mapForeignKeyRow),
    triggers: triggers.map(mapTriggerRow),
  }
}

export function liveTables(schema: LiveSchema): string[] {
  return [...new Set(schema.columns.map((column) => column.table))]
}

export function primaryKeyColumns(schema: LiveSchema, table: string): string[] {
  return schema.indexes
    .filter((index) => index.table === table && index.indexName === 'PRIMARY')
    .sort((left, right) => left.seq - right.seq)
    .map((index) => index.column)
}

export function isSingleIdPrimaryKey(schema: LiveSchema, table: string): boolean {
  const columns = primaryKeyColumns(schema, table)
  return columns.length === 1 && columns[0] === 'id'
}

export function columnOn(
  schema: LiveSchema,
  table: string,
  column: string,
): LiveColumn | undefined {
  return schema.columns.find((item) => item.table === table && item.column === column)
}

export function isGeneratedExtra(extra: string): boolean {
  const upper = extra.toUpperCase()
  return upper.includes('STORED GENERATED') || upper.includes('VIRTUAL GENERATED')
}

export function inUniqueIndex(schema: LiveSchema, table: string, column: string): boolean {
  return schema.indexes.some(
    (index) => index.table === table && index.column === column && !index.nonUnique,
  )
}

export function foreignKeyFor(
  schema: LiveSchema,
  table: string,
  column: string,
): LiveForeignKey | undefined {
  return schema.foreignKeys.find((key) => key.table === table && key.column === column)
}

export function uniqueIndexCompanions(
  schema: LiveSchema,
  table: string,
  column: string,
): string[][] {
  const names = new Set(
    schema.indexes
      .filter((index) => index.table === table && index.column === column && !index.nonUnique)
      .map((index) => index.indexName),
  )
  const groups: string[][] = []
  for (const name of names) {
    const companions = schema.indexes
      .filter(
        (index) => index.table === table && index.indexName === name && index.column !== column,
      )
      .sort((left, right) => left.seq - right.seq)
      .map((index) => index.column)
    groups.push(companions)
  }
  return groups
}
