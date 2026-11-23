import type { MapEntry } from './mapSchema.js'
import { parentColumn } from './parentColumn.js'

/**
 * The only columns that may carry `json_walk: ignore`. The value is copied as stored and the
 * JSON walk never reads it. Add a column here only in a change the privacy officer reviews.
 */
export const JSON_WALK_IGNORE_COLUMNS: readonly string[] = ['scheduled_work_item.payload_json']

export function assertJsonWalkIgnore(entries: readonly MapEntry[]): void {
  const withChildren = new Set<string>()
  for (const entry of entries) {
    if (entry.path !== undefined) withChildren.add(`${entry.table}.${parentColumn(entry.path)}`)
  }
  for (const entry of entries) {
    if (entry.json_walk === undefined || entry.column === undefined) continue
    const where = `${entry.table}.${entry.column}`
    if (!JSON_WALK_IGNORE_COLUMNS.includes(where)) {
      throw new Error(`json_walk ignore is not named for ${where}`)
    }
    if (withChildren.has(where)) {
      throw new Error(`${where}: json_walk ignore cannot have path children`)
    }
    if (entry.unmapped !== undefined) {
      throw new Error(`${where}: json_walk ignore cannot set unmapped`)
    }
  }
}
