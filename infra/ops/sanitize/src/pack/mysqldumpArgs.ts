import type { MapEntry, MapFile } from '../map/mapSchema.js'

export const PASS1_FLAGS = [
  '--single-transaction',
  '--routines',
  '--triggers',
  '--events=false',
  '--set-gtid-purged=OFF',
  '--no-tablespaces',
  '--hex-blob',
  '--default-character-set=utf8mb4',
  '--skip-comments',
] as const

export const PASS1_FLAG_STRING = PASS1_FLAGS.join(' ')

export function isTableLevelDelete(entry: MapEntry): boolean {
  return entry.action === 'delete_rows' && entry.column === undefined && entry.path === undefined
}

export function deleteRowsTables(map: MapFile): string[] {
  const names = map.entries.filter(isTableLevelDelete).map((entry) => entry.table)
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

export function helperTables(liveTables: readonly string[]): string[] {
  return liveTables
    .filter((name) => name.startsWith('_sanitize_'))
    .sort((a, b) => a.localeCompare(b))
}

/** Derived from the map plus every live `_sanitize_` table. Never a typed ignore list. */
export function ignoreTables(map: MapFile, liveTables: readonly string[]): string[] {
  return [...deleteRowsTables(map), ...helperTables(liveTables)]
}

/**
 * Verified TLS against the RDS global bundle. Empty when DB_SSL_CA_PATH is unset (local import).
 * Dumps from the clone use VERIFY_CA; a restore to a named host uses VERIFY_IDENTITY.
 */
export function tlsClientArgs(
  caPath = process.env.DB_SSL_CA_PATH,
  mode: 'VERIFY_CA' | 'VERIFY_IDENTITY' = 'VERIFY_CA',
): string[] {
  if (caPath == null || caPath.length === 0) return []
  return [`--ssl-mode=${mode}`, `--ssl-ca=${caPath}`]
}

export function pass1Args(database: string, ignored: readonly string[]): string[] {
  return [
    ...PASS1_FLAGS,
    ...ignored.map((table) => `--ignore-table=${database}.${table}`),
    database,
  ]
}

export function pass2Args(database: string, deleted: readonly string[]): string[] {
  const flags = PASS1_FLAGS.filter((flag) => flag !== '--routines')
  return [...flags, '--no-data', database, ...deleted]
}

export function pass2FlagString(): string {
  return [...PASS1_FLAGS.filter((flag) => flag !== '--routines'), '--no-data'].join(' ')
}
