import type { NoahEsGrantItemStatus } from '@quiver/types'
import { noahEsRequestedGrantNames } from './buildNoahEsAppConnectionRequestBody'

export type NoahEsGrantItem = {
  name: string
  status: NoahEsGrantItemStatus
}

const STATUSES = new Set<NoahEsGrantItemStatus>(['Granted', 'Denied', 'PendingApproval'])

function isStatus(value: unknown): value is NoahEsGrantItemStatus {
  return typeof value === 'string' && STATUSES.has(value as NoahEsGrantItemStatus)
}

/**
 * Read GetCurrentDataAccess the way HIMSA publishes it.
 * Only PatientFields, DataTypes, and UserAccountAccessLevels, and only rows this increment requested.
 * An empty result means "do not mark connected".
 */
export function collectGrantItems(body: unknown): NoahEsGrantItem[] {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return []
  }
  const record = body as Record<string, unknown>
  const requested = noahEsRequestedGrantNames()
  const byName = new Map<string, NoahEsGrantItemStatus>()
  for (const key of [
    'PatientFields',
    'patientFields',
    'DataTypes',
    'dataTypes',
    'UserAccountAccessLevels',
    'userAccountAccessLevels',
  ]) {
    readAccessArray(record[key], requested, byName)
  }
  return [...byName.entries()].map(([name, status]) => ({ name, status }))
}

export function grantItemsHadGranted(items: readonly NoahEsGrantItem[]): boolean {
  return items.some((item) => item.status === 'Granted')
}

function readAccessArray(
  node: unknown,
  requested: ReadonlySet<string>,
  byName: Map<string, NoahEsGrantItemStatus>,
): void {
  if (!Array.isArray(node)) {
    return
  }
  for (const entry of node) {
    if (entry == null || typeof entry !== 'object' || Array.isArray(entry)) {
      continue
    }
    const record = entry as Record<string, unknown>
    const access = record.Access ?? record.access
    const field = record.Field ?? record.field
    if (!isStatus(access)) {
      continue
    }
    if (typeof field !== 'string' && typeof field !== 'number') {
      continue
    }
    const name = String(field)
    if (!requested.has(name) || byName.has(name)) {
      continue
    }
    byName.set(name, access)
  }
}
