import type { WaiverRef } from '../map/mapSchema.js'
import type { MapEntry } from '../map/mapSchema.js'
import { foreignKeyFor, type LiveSchema } from './liveSchema.js'
import { tableClass } from './tableClass.js'

const SIGNALS = [
  'patient_id',
  'person_id',
  'first_name',
  'last_name',
  'full_name',
  'email',
  'phone',
  'mobile',
  'dob',
  'birth',
  'ssn',
  'address',
  'street',
  'city',
  'zip',
  'postal',
  'mrn',
  'insurance',
  'member_id',
  'note',
  'comment',
  'answer',
  'response',
  'free_text',
]

const ADDRESS_TABLES = new Set(['org', 'location', 'org_operational_profile', 'vendor'])
const ADDRESS_SEGMENTS = new Set(['address', 'city', 'postal', 'zip', 'street'])

function skippedColumn(entries: readonly MapEntry[]): Set<string> {
  const skipped = new Set<string>()
  for (const entry of entries) {
    if (entry.column === undefined) continue
    const kept =
      entry.action === 'scrub_fake' ||
      entry.action === 'secrets_null' ||
      entry.action === 'structural_remap'
    if (kept) skipped.add(`${entry.table}\u0000${entry.column}`)
  }
  return skipped
}

function hasSignal(parts: readonly string[], signal: string): boolean {
  const want = signal.split('_')
  for (let start = 0; start <= parts.length - want.length; start += 1) {
    if (want.every((part, index) => parts[start + index] === part)) return true
  }
  return false
}

export function columnHitsPhiSignal(table: string, column: string): boolean {
  if (column === 'phone_type') return false
  const parts = column.split('_').filter((part) => part.length > 0)
  for (const signal of SIGNALS) {
    if (!hasSignal(parts, signal)) continue
    if (ADDRESS_TABLES.has(table) && ADDRESS_SEGMENTS.has(signal)) continue
    return true
  }
  return false
}

function keyShaped(column: string): boolean {
  return column === 'id' || column === 'slug' || column.endsWith('_id') || column.endsWith('_slug')
}

function idRemapped(entries: readonly MapEntry[], table: string): boolean {
  return entries.some(
    (entry) =>
      entry.table === table &&
      entry.column === 'id' &&
      entry.action === 'structural_remap' &&
      entry.remap_format === 'surrogate_int',
  )
}

function forcedForeignKey(
  schema: LiveSchema,
  entries: readonly MapEntry[],
  table: string,
  column: string,
): boolean {
  const foreign = foreignKeyFor(schema, table, column)
  if (foreign === undefined) return false
  return (
    tableClass(entries, foreign.referencedTable) === 'phi' ||
    idRemapped(entries, foreign.referencedTable)
  )
}

export function safeTablePhiFindings(
  schema: LiveSchema,
  entries: readonly MapEntry[],
  waivers: readonly WaiverRef[] = [],
): string[] {
  const skipped = skippedColumn(entries)
  const waived = new Set(waivers.map((waiver) => `${waiver.table}\u0000${waiver.column}`))
  const findings: string[] = []
  for (const column of schema.columns) {
    if (tableClass(entries, column.table) !== 'safe') continue
    const key = `${column.table}\u0000${column.column}`
    if (skipped.has(key)) continue
    const where = `${column.table}.${column.column}`
    if (forcedForeignKey(schema, entries, column.table, column.column)) {
      findings.push(`safe foreign key ${where} must be in key_remap`)
      continue
    }
    if (waived.has(key)) continue
    if (keyShaped(column.column) || foreignKeyFor(schema, column.table, column.column)) {
      findings.push(`safe key column ${where} is not in key_remap`)
      continue
    }
    if (columnHitsPhiSignal(column.table, column.column)) {
      findings.push(`possible PHI column ${where} in safe table; fix the design or reclassify`)
    }
  }
  return findings
}
