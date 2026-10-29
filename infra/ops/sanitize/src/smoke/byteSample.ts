import type { MapEntry, MapFile } from '../map/mapSchema.js'

export function parentColumn(path: string): string {
  const cut = path.search(/[.[]/)
  return cut === -1 ? path : path.slice(0, cut)
}

export function jsonExtractPath(path: string): string {
  const column = parentColumn(path)
  const rest = path.slice(column.length)
  const body = rest.replace(/\[\]/g, '[*]')
  if (body.startsWith('[')) return `$${body}`
  if (body.startsWith('.')) return `$${body.replace(/\[\]/g, '[*]')}`
  return '$'
}

export function pathChanges(entry: MapEntry): boolean {
  return (
    entry.action !== 'keep' ||
    entry.guard !== undefined ||
    entry.generalize !== undefined ||
    entry.rewrite !== undefined
  )
}

function columnChanges(entries: readonly MapEntry[], table: string, column: string): boolean {
  return entries.some((entry) => {
    return (
      entry.table === table &&
      entry.path !== undefined &&
      parentColumn(entry.path) === column &&
      pathChanges(entry)
    )
  })
}

export function byteSampleColumns(
  map: MapFile,
  includeTable: (table: string) => boolean = () => true,
): { table: string; column: string }[] {
  return map.entries.flatMap((entry) => {
    if (
      !entry.column ||
      entry.action !== 'keep' ||
      entry.generalize ||
      entry.guard ||
      entry.rewrite
    )
      return []
    if (!includeTable(entry.table)) return []
    if (columnChanges(map.entries, entry.table, entry.column)) return []
    return [{ table: entry.table, column: entry.column }]
  })
}

export function innerKeepPaths(map: MapFile, table: string, column: string): MapEntry[] {
  return map.entries.filter((entry) => {
    if (entry.table !== table || !entry.path || parentColumn(entry.path) !== column) return false
    return entry.action === 'keep' && !entry.guard && !entry.generalize && !entry.rewrite
  })
}

export function excludedJsonParents(map: MapFile): { table: string; column: string }[] {
  const seen = new Set<string>()
  const out: { table: string; column: string }[] = []
  for (const entry of map.entries) {
    if (!entry.column) continue
    if (!columnChanges(map.entries, entry.table, entry.column) && !entry.guard) continue
    const key = `${entry.table}.${entry.column}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ table: entry.table, column: entry.column })
  }
  return out
}
