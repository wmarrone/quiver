import { requireClassB } from '../badValues/classB.js'
import { logInfo } from '../log.js'
import type { FakeFormat, MapEntry, WaiverRef } from '../map/mapSchema.js'
import {
  columnOn,
  foreignKeyFor,
  inUniqueIndex,
  isGeneratedExtra,
  isSingleIdPrimaryKey,
  liveTables,
  type LiveSchema,
} from './liveSchema.js'
import { safeTablePhiFindings } from './safeTablePhi.js'
import { tableClass } from './tableClass.js'
import { assertSafeColumns, SchemaStop, type SafeColumnDocument } from '../pin/imageSchema.js'

const FAKE_MIN: Record<FakeFormat, number> = {
  guid: 36,
  email: 33,
  email_org_domain: 54,
  phone: 12,
  phone_ext: 3,
  name_part: 9,
  short_label: 4,
  name_full: 19,
  address: 16,
  city: 14,
  free_text: 19,
  ip: 9,
  opaque: 8,
  serial: 12,
  tax_id: 10,
  url: 40,
}

const HELPER = /^_sanitize_/

function fail(message: string): never {
  if (message.startsWith('unmapped column')) requireClassB('unmapped_column')
  else if (message.startsWith('map table absent') || message.startsWith('unclassified table')) {
    requireClassB('unmapped_table')
  } else requireClassB('structure')
  throw new Error(message)
}

function hasColumn(entry: MapEntry): entry is MapEntry & { column: string } {
  return entry.column !== undefined
}

export function assertMapTablesLive(schema: LiveSchema, entries: MapEntry[]): void {
  const live = new Set(liveTables(schema).filter((table) => !HELPER.test(table)))
  for (const table of new Set(entries.map((entry) => entry.table))) {
    if (!live.has(table)) fail(`map table absent ${table}`)
  }
}

export function assertMapColumnsLive(schema: LiveSchema, entries: MapEntry[]): void {
  for (const entry of entries.filter(hasColumn)) {
    if (columnOn(schema, entry.table, entry.column) === undefined) {
      fail(`map column absent ${entry.table}.${entry.column}`)
    }
  }
}

export function assertLiveTablesMapped(schema: LiveSchema, entries: MapEntry[]): void {
  for (const table of liveTables(schema)) {
    if (HELPER.test(table)) continue
    if (tableClass(entries, table) === undefined) fail(`unclassified table ${table}`)
  }
}

function phiTable(entries: readonly MapEntry[], table: string): boolean {
  return tableClass(entries, table) === 'phi'
}

export function assertLiveColumnsMapped(schema: LiveSchema, entries: MapEntry[]): void {
  const mapped = new Set(
    entries.filter(hasColumn).map((entry) => `${entry.table}\u0000${entry.column}`),
  )
  for (const column of schema.columns) {
    if (HELPER.test(column.table) || tableClass(entries, column.table) === 'safe') continue
    if (!mapped.has(`${column.table}\u0000${column.column}`)) {
      fail(`unmapped column ${column.table}.${column.column}`)
    }
  }
}

function formatMinimum(format: FakeFormat): number {
  return FAKE_MIN[format]
}

export function assertScrubLengths(schema: LiveSchema, entries: MapEntry[]): void {
  for (const entry of entries.filter(hasColumn)) {
    if (!phiTable(entries, entry.table)) continue
    if (entry.action !== 'scrub_fake' || entry.fake_format === undefined) continue
    const live = columnOn(schema, entry.table, entry.column)
    if (live === undefined) continue
    const length = live.characterMaximumLength ?? 0
    const where = `${entry.table}.${entry.column}`
    if (inUniqueIndex(schema, entry.table, entry.column) && length < 16) {
      fail(`scrub_fake unique index shorter than 16 ${where}`)
    }
    if (length < formatMinimum(entry.fake_format)) fail(`scrub_fake shorter than format ${where}`)
  }
}

export function assertSurrogateDomains(schema: LiveSchema, entries: MapEntry[]): void {
  for (const entry of entries.filter(hasColumn)) {
    const klass = tableClass(entries, entry.table)
    if (klass !== 'phi' && klass !== 'safe') continue
    if (entry.remap_format !== 'surrogate_int') continue
    if (entry.remap_domain !== undefined) continue
    if (foreignKeyFor(schema, entry.table, entry.column) !== undefined) continue
    if (entry.column === 'id' && isSingleIdPrimaryKey(schema, entry.table)) continue
    fail(`surrogate_int missing remap_domain ${entry.table}.${entry.column}`)
  }
}

export function assertGeneratedActions(schema: LiveSchema, entries: MapEntry[]): void {
  for (const column of schema.columns) {
    if (HELPER.test(column.table) || !phiTable(entries, column.table)) continue
    if (!isGeneratedExtra(column.extra)) continue
    const entry = entries
      .filter(hasColumn)
      .find((item) => item.table === column.table && item.column === column.column)
    if (entry === undefined) continue
    if (entry.action !== 'keep' && entry.action !== 'structural_remap') {
      fail(`generated column action ${column.table}.${column.column}`)
    }
  }
}

export function coverageGate(
  schema: LiveSchema,
  entries: MapEntry[],
  waivers: readonly WaiverRef[] = [],
  safeColumns: SafeColumnDocument,
): string[] {
  assertMapTablesLive(schema, entries)
  assertMapColumnsLive(schema, entries)
  assertLiveTablesMapped(schema, entries)
  assertLiveColumnsMapped(schema, entries)
  assertScrubLengths(schema, entries)
  assertSurrogateDomains(schema, entries)
  assertGeneratedActions(schema, entries)
  const findings = safeTablePhiFindings(schema, entries, waivers)
  const blocking = findings.find((finding) => !finding.startsWith('possible PHI column'))
  if (blocking !== undefined) fail(blocking)
  const warnings = findings.filter((finding) => finding.startsWith('possible PHI column'))
  for (const warning of warnings) logInfo(warning)
  if (safeColumns === undefined) {
    throw new SchemaStop('safe_column_unknown', {
      migrationHead: 'unreadable',
      migrationNames: 'unread',
      safeColumns: 'unread',
    })
  }
  assertSafeColumns(
    schema.columns.map((column) => ({ table: column.table, column: column.column })),
    safeColumns,
    entries,
  )
  return warnings
}
