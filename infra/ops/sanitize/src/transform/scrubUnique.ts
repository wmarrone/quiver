import {
  idText,
  queryRows,
  quoteIdent,
  uniqueIndexCompanions,
  inUniqueIndex,
  type LiveSchema,
  type SqlConn,
  type SqlRow,
} from '../schema-coverage/liveSchema.js'
import { scrubBatch, type ScrubBatchInput } from './scrubFake.js'

const PROBE_ATTEMPTS = 33

export function scopeKey(values: readonly unknown[]): string {
  return values.map((value) => (value == null ? '' : String(value))).join('\u0000')
}

export function uniqueScope(
  schema: LiveSchema,
  table: string,
  column: string,
): { unique: boolean; companions: string[] } {
  if (!inUniqueIndex(schema, table, column)) return { unique: false, companions: [] }
  let companions: string[] = []
  let seen = false
  for (const group of uniqueIndexCompanions(schema, table, column)) {
    if (!seen || group.length < companions.length) companions = group
    seen = true
  }
  return { unique: true, companions }
}

export function mergeConflicts(
  existing: Map<string, Set<string>>,
  found: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  let added = false
  for (const [scope, values] of found) {
    const set = existing.get(scope) ?? new Set<string>()
    for (const value of values) {
      if (set.has(value)) continue
      set.add(value)
      added = true
    }
    existing.set(scope, set)
  }
  return added
}

function rememberAssigned(
  existing: Map<string, Set<string>>,
  rows: ScrubBatchInput['rows'],
  assigned: ReadonlyMap<string, string | null>,
): void {
  for (const row of rows) {
    const value = assigned.get(row.id)
    if (value == null || value === '') continue
    const scope = row.scopeKey ?? ''
    const set = existing.get(scope) ?? new Set<string>()
    set.add(value)
    existing.set(scope, set)
  }
}

function conflictsFromRows(
  companions: readonly string[],
  assigned: ReadonlyMap<string, string | null>,
  rows: readonly SqlRow[],
): Map<string, Set<string>> {
  const owners = new Map<string, string>()
  for (const [id, value] of assigned) {
    if (value != null && value !== '') owners.set(id, value)
  }
  const found = new Map<string, Set<string>>()
  for (const row of rows) {
    const value = row.value == null ? '' : String(row.value)
    if (value === '') continue
    if (owners.get(idText(row.id)) === value) continue
    const key = scopeKey(companions.map((name) => row[name]))
    const set = found.get(key) ?? new Set<string>()
    set.add(value)
    found.set(key, set)
  }
  return found
}

export async function columnConflicts(
  conn: SqlConn,
  table: string,
  column: string,
  companions: readonly string[],
  assigned: ReadonlyMap<string, string | null>,
): Promise<Map<string, Set<string>>> {
  const values = [
    ...new Set(
      [...assigned.values()].filter((value): value is string => value != null && value !== ''),
    ),
  ]
  if (values.length === 0) return new Map()
  const extra = companions.map((name) => `, ${quoteIdent(name)} AS ${quoteIdent(name)}`).join('')
  const marks = values.map(() => '?').join(', ')
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, ${quoteIdent(column)} AS value${extra} FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} IN (${marks})`,
    values,
  )
  return conflictsFromRows(companions, assigned, rows)
}

export async function assignWithCollisions(
  input: ScrubBatchInput & { existingByScope: Map<string, Set<string>> },
  probe: (
    assigned: ReadonlyMap<string, string | null>,
  ) => Promise<ReadonlyMap<string, ReadonlySet<string>>>,
): Promise<Map<string, string | null>> {
  const existing = input.existingByScope
  let assigned = scrubBatch(input)
  if (input.unique !== true) return assigned
  for (let attempt = 0; attempt < PROBE_ATTEMPTS; attempt += 1) {
    if (!mergeConflicts(existing, await probe(assigned))) {
      rememberAssigned(existing, input.rows, assigned)
      return assigned
    }
    assigned = scrubBatch(input)
  }
  throw new Error('scrub_fake collision attempts exhausted')
}
