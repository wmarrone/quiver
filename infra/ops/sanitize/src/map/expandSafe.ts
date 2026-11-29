import { assertJsonWalkIgnore } from './jsonWalkIgnore.js'
import type { AuditResourceRule, KeyPathRef, MapEntry, MapFile } from './mapSchema.js'
import { parentColumn } from './parentColumn.js'

const EXPANDED = 'Safe-table column rule expanded from the map root.'

function bare(entry: MapEntry): boolean {
  return entry.column === undefined && entry.path === undefined
}

function classEntry(entries: readonly MapEntry[], table: string): MapEntry | undefined {
  return entries.find((entry) => entry.table === table && bare(entry))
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
  ]
  for (const row of rows) assertRootTable(file, row.table)
}

function assertClassified(file: MapFile, table: string, where: string): void {
  const found = classEntry(file.entries, table)
  if (found === undefined) throw new Error(`${where} names an unknown table`)
  if (found.class === 'delete_rows') throw new Error(`${where} is delete_rows and is cleared`)
}

function ruleKey(rule: AuditResourceRule): string {
  return `${rule.resource_type ?? ''}\u0000${rule.when_action ?? ''}\u0000${rule.when_value ?? ''}`
}

function assertKeepRule(file: MapFile, rule: AuditResourceRule): void {
  const label = rule.resource_type ?? 'zero'
  if (rule.lookup !== undefined || rule.else_lookup !== undefined) {
    throw new Error(`audit resource keep ${label} cannot set lookup`)
  }
  if (rule.when_value === 'zero') {
    if (rule.resource_type !== undefined || rule.when_action !== undefined) {
      throw new Error('audit resource zero rule cannot set a type or an action')
    }
    return
  }
  if (rule.when_action !== undefined) {
    throw new Error(`audit resource keep ${label} cannot set an action`)
  }
  if (rule.resource_type === undefined) throw new Error('audit resource keep needs a resource_type')
  assertClassified(file, rule.resource_type, `audit resource rule ${rule.resource_type}`)
}

function assertLookupRule(file: MapFile, rule: AuditResourceRule): void {
  if (rule.when_value !== undefined) {
    throw new Error(`audit resource lookup ${rule.resource_type ?? ''} cannot set when_value`)
  }
  if (rule.resource_type === undefined || rule.lookup === undefined) {
    throw new Error('audit resource lookup needs a resource_type and a lookup')
  }
  assertClassified(file, rule.lookup, `audit resource lookup ${rule.lookup}`)
  if (rule.else_lookup !== undefined) {
    assertClassified(file, rule.else_lookup, `audit resource else_lookup ${rule.else_lookup}`)
  }
}

function assertAuditResourceRules(file: MapFile): void {
  const seen = new Set<string>()
  for (const rule of file.audit_resource_id ?? []) {
    const key = ruleKey(rule)
    if (seen.has(key)) throw new Error(`duplicate audit resource rule ${key}`)
    seen.add(key)
    if (rule.action === 'keep') assertKeepRule(file, rule)
    else assertLookupRule(file, rule)
  }
}

export function assertTableClasses(file: MapFile): void {
  assertOneClass(file.entries)
  assertSafeShape(file.entries)
  assertJsonWalkIgnore(file.entries)
  assertUnmapped(file.entries)
  assertRootTargets(file)
  assertAuditResourceRules(file)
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
    ...(row.shape === undefined ? {} : { shape: row.shape }),
  }
}
