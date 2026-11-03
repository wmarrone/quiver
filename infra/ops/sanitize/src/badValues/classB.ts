/**
 * Stops that still fail the run. A new kind belongs in this list and in PLANTED.
 * QVR-151 adds schema_mismatch and safe_column_unknown beside these.
 */
export const CLASS_B_STOPS = [
  'structure',
  'unmapped_table',
  'unmapped_column',
  'map_determination_mismatch',
  'watermark',
  'identity_probe',
  'provenance',
  'json_id_path',
  'host_type',
  'min_id',
  'orphan_ceiling',
] as const

export type ClassBStop = (typeof CLASS_B_STOPS)[number]

/** A production stop names its kind. A kind that is not in the planted list cannot be thrown. */
export function requireClassB(kind: ClassBStop): void {
  if (!CLASS_B_STOPS.includes(kind)) throw new Error(`no planted case for ${kind}`)
}

function stop(table: string, column: string): Error {
  return new Error(`${table}.${column} count=1`)
}

const HOST_TYPES = new Set(['clinic', 'vendor'])

/**
 * One planted bad sample per stop. A kind with no planted sample throws, so adding a kind
 * without a case fails the AC 5 loop.
 */
export function assertClassB(kind: string, sample: unknown): void {
  const row = sample as { table?: string; column?: string; id?: number; value?: unknown }
  const table = row.table ?? 'fixture'
  const column = row.column ?? 'column'
  switch (kind) {
    case 'structure':
      if (row.value === 'broken') throw stop(table, column)
      return
    case 'unmapped_table':
      if (row.value === 'missing-table') throw stop(table, column)
      return
    case 'unmapped_column':
      if (row.value === 'missing-column') throw stop(table, column)
      return
    case 'map_determination_mismatch':
      if (row.value === 'mismatch') throw stop(table, column)
      return
    case 'watermark':
      if (row.value === 'missing-watermark') throw stop(table, column)
      return
    case 'identity_probe':
      if (row.value === 'wrong-server') throw stop(table, column)
      return
    case 'provenance':
      if (row.value === 'wrong-clone') throw stop(table, column)
      return
    case 'json_id_path':
      if (row.value === 'unmapped-id') throw stop(table, column)
      return
    case 'host_type':
      if (typeof row.value === 'string' && !HOST_TYPES.has(row.value)) throw stop(table, column)
      return
    case 'min_id':
      if (typeof row.id === 'number' && row.id <= 0) throw stop(table, column)
      return
    case 'orphan_ceiling':
      if (typeof row.id === 'number' && row.id > 1000) throw stop(table, column)
      return
    default:
      throw new Error(`no planted case for ${kind}`)
  }
}
