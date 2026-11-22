import type { MapEntry, MapFile } from '../map/mapSchema.js'
import { parentColumn } from '../map/parentColumn.js'

export { parentColumn }

export function jsonExtractPath(path: string): string {
  const rest = path.slice(parentColumn(path).length)
  return `$${rest.replace(/\[\]/g, '[*]')}`
}

export function innerKeepPaths(map: MapFile, table: string, column: string): MapEntry[] {
  return map.entries.filter((entry) => {
    if (entry.table !== table || !entry.path || parentColumn(entry.path) !== column) return false
    return entry.action === 'keep' && !entry.guard && !entry.generalize && !entry.rewrite
  })
}
