import type { NoahEsGrantItemStatus } from '@quiver/types'

export type NoahEsGrantItem = {
  name: string
  status: NoahEsGrantItemStatus
}

const STATUSES = new Set<NoahEsGrantItemStatus>(['Granted', 'Denied', 'PendingApproval'])

function isStatus(value: unknown): value is NoahEsGrantItemStatus {
  return typeof value === 'string' && STATUSES.has(value as NoahEsGrantItemStatus)
}

/**
 * Walk a GetCurrentDataAccess payload for Granted / Denied / PendingApproval items.
 * Does not invent a HIMSA schema. An empty walk means "do not mark connected".
 */
export function collectGrantItems(body: unknown): NoahEsGrantItem[] {
  const items: NoahEsGrantItem[] = []
  walk(body, items, 0)
  return items
}

export function grantItemsHadGranted(items: readonly NoahEsGrantItem[]): boolean {
  return items.some((item) => item.status === 'Granted')
}

function walk(node: unknown, items: NoahEsGrantItem[], depth: number): void {
  if (depth > 12 || node == null) {
    return
  }
  if (Array.isArray(node)) {
    for (const entry of node) {
      walk(entry, items, depth + 1)
    }
    return
  }
  if (typeof node !== 'object') {
    return
  }
  const record = node as Record<string, unknown>
  const status = record.status ?? record.Status ?? record.accessStatus
  const name =
    record.name ?? record.Name ?? record.field ?? record.Field ?? record.dataType ?? record.DataType
  if (isStatus(status) && (typeof name === 'string' || typeof name === 'number')) {
    items.push({ name: String(name), status })
  }
  for (const value of Object.values(record)) {
    if (value != null && typeof value === 'object') {
      walk(value, items, depth + 1)
    }
  }
}
