import type { KeyPathRef, MapEntry, MapFile } from './mapSchema.js'

const EXPANDED = 'Safe-table column rule expanded from the map root.'

function bare(entry: MapEntry): boolean {
  return entry.column === undefined && entry.path === undefined
}

function classEntry(entries: readonly MapEntry[], table: string): MapEntry | undefined {
  return entries.find((entry) => entry.table === table && bare(entry))
}

function parentColumn(path: string): string {
  const cut = path.search(/[.[]/)
  return cut === -1 ? path : path.slice(0, cut)
}

function assertOneClass(entries: readonly MapEntry[]): void {
  const tables = new Set(entries.map((entry) => entry.table))
  for (const table of tables) {
    const found = entries.filter((entry) => entry.table === table && bare(entry))
    if (found.length === 0) throw new Error(`unclassified table ${table}`)
    if (found.length > 1) throw new Error(`duplicate class ${table}`)
  }
}

function assertSafeShape(entries: readonly MapEntry[]): void {
  for (const entry of entries) {
    if (classEntry(entries, entry.table)?.class !== 'safe' || bare(entry)) continue
    if (entry.column !== undefined) {
      throw new Error(`${entry.table}.${entry.column}: safe table cannot list a column`)
    }
    if (entry.path !== undefined) {
      throw new Error(`${entry.table}.${entry.path}: safe table cannot list a path`)
    }
  }
}

function assertUnmapped(entries: readonly MapEntry[]): void {
  const parents = new Set<string>()
  for (const entry of entries) {
    if (entry.path === undefined) continue
    parents.add(`${entry.table}\u0000${parentColumn(entry.path)}`)
  }
  for (const entry of entries) {
    if (entry.unmapped === undefined || entry.column === undefined) continue
    const where = `${entry.table}.${entry.column}`
    if (classEntry(entries, entry.table)?.class !== 'phi') {
      throw new Error(`${where}: unmapped is only allowed on a phi column`)
    }
    if (!parents.has(`${entry.table}\u0000${entry.column}`)) {
      throw new Error(`${where}: unmapped needs path children`)
    }
  }
}

function assertRootTable(file: MapFile, table: string): void {
  if (classEntry(file.entries, table)?.class === 'safe') return
  throw new Error(`${table}: a safe-table list names a table that is not class safe`)
}

function assertRootTargets(file: MapFile): void {
  const rows = [
    ...(file.contact_scrub ?? []),
    ...(file.free_text_scrub ?? []),
    ...(file.safe_secrets_null ?? []),
    ...(file.key_remap ?? []),
    ...(file.key_path_remap ?? []),
    ...(file.safe_table_waivers ?? []),
    ...(file.orphan_policy ?? []),
  ]
  for (const row of rows) assertRootTable(file, row.table)
}

export function assertTableClasses(file: MapFile): void {
  assertOneClass(file.entries)
  assertSafeShape(file.entries)
  assertUnmapped(file.entries)
  assertRootTargets(file)
}

function scrubEntry(
  row: { table: string; column: string; fake_format: MapEntry['fake_format'] },
  role: MapEntry['semantic_role'],
): MapEntry {
  return {
    table: row.table,
    column: row.column,
    action: 'scrub_fake',
    semantic_role: role,
    identifies: 'none',
    notes: EXPANDED,
    fake_format: row.fake_format,
  }
}

export function expandSafeEntries(file: MapFile): MapEntry[] {
  const scrubs = (file.contact_scrub ?? []).map((row) => scrubEntry(row, 'direct_identifier'))
  const text = (file.free_text_scrub ?? []).map((row) => scrubEntry(row, 'free_text'))
  const secrets = (file.safe_secrets_null ?? []).map(
    (row): MapEntry => ({
      table: row.table,
      column: row.column,
      action: 'secrets_null',
      semantic_role: 'secret',
      identifies: 'none',
      notes: EXPANDED,
    }),
  )
  const keys = (file.key_remap ?? []).map(
    (row): MapEntry => ({
      table: row.table,
      column: row.column,
      action: 'structural_remap',
      semantic_role: row.semantic_role,
      identifies: row.identifies,
      notes: row.notes,
      remap_format: row.remap_format,
      ...(row.remap_domain === undefined ? {} : { remap_domain: row.remap_domain }),
    }),
  )
  const paths = (file.key_path_remap ?? []).map(pathEntry)
  return [...file.entries, ...scrubs, ...text, ...secrets, ...keys, ...paths]
}

function pathEntry(row: KeyPathRef): MapEntry {
  if (row.action === 'structural_remap' && row.remap_format === undefined) {
    throw new Error(`${row.table}.${row.path}: structural_remap needs a remap_format`)
  }
  return {
    table: row.table,
    path: row.path,
    action: row.action,
    semantic_role: row.semantic_role,
    identifies: row.identifies,
    notes: row.notes,
    ...(row.remap_format === undefined ? {} : { remap_format: row.remap_format }),
    ...(row.remap_domain === undefined ? {} : { remap_domain: row.remap_domain }),
  }
}
