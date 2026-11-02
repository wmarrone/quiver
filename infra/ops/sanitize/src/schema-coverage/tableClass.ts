import type { MapEntry } from '../map/mapSchema.js'

export type TableClass = 'safe' | 'phi' | 'delete_rows'

export function tableClass(entries: readonly MapEntry[], table: string): TableClass | undefined {
  for (const entry of entries) {
    if (entry.table !== table || entry.class === undefined) continue
    if (entry.column !== undefined || entry.path !== undefined) continue
    return entry.class
  }
  return undefined
}

export function isSafeTable(entries: readonly MapEntry[], table: string): boolean {
  return tableClass(entries, table) === 'safe'
}
