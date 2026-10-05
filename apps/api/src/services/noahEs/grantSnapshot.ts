import { NOAH_ES_PATIENT_MANAGEMENT_GRANT, type NoahEsGrantItemStatus } from '@quiver/types'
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
 * Patient fields use field, data types use dataType, and user-account levels use accessLevel.
 * controlPatientManagement is a scalar. NotRequested is omitted, not recorded as Denied.
 * Only names this catalog requested are kept.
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
  readPatientManagement(
    record.controlPatientManagement ?? record.ControlPatientManagement,
    requested,
    byName,
  )
  return [...byName.entries()].map(([name, status]) => ({ name, status }))
}

export function grantItemsHadGranted(items: readonly NoahEsGrantItem[]): boolean {
  return items.some((item) => item.status === 'Granted')
}

/** Numeric data-type catalog names HIMSA marked Granted. Patient fields are not included. */
export function grantedDataTypeCodes(items: readonly NoahEsGrantItem[]): number[] {
  const codes: number[] = []
  for (const item of items) {
    if (item.status !== 'Granted' || !/^\d+$/.test(item.name)) continue
    codes.push(Number(item.name))
  }
  return codes
}

/**
 * The wider request has been decided when a name that was missing or still pending
 * comes back Granted or Denied. A refresh that repeats the previous grant has not.
 */
export function grantUpdateDecided(
  prior: readonly NoahEsGrantItem[],
  next: readonly NoahEsGrantItem[],
): boolean {
  const priorStatus = new Map(prior.map((item) => [item.name, item.status]))
  return next.some((item) => {
    if (item.status !== 'Granted' && item.status !== 'Denied') {
      return false
    }
    const before = priorStatus.get(item.name)
    return before == null || before === 'PendingApproval'
  })
}

/** Every name this catalog asks for is Granted or Denied. A missing or pending name is still open. */
export function requestedGrantSettled(items: readonly NoahEsGrantItem[]): boolean {
  const byName = new Map(items.map((item) => [item.name, item.status]))
  for (const name of noahEsRequestedGrantNames()) {
    const status = byName.get(name)
    if (status !== 'Granted' && status !== 'Denied') {
      return false
    }
  }
  return true
}

/** Stored grant. Name to status for requested rows only, so a full catalog stays under the ciphertext cap. */
export function compactGrantSnapshot(items: readonly NoahEsGrantItem[]): string {
  const requested: Record<string, NoahEsGrantItemStatus> = {}
  for (const item of items) {
    requested[item.name] = item.status
  }
  return JSON.stringify({ requested })
}

/** Compact snapshots and older raw HIMSA documents both become grant items. */
export function grantItemsFromSnapshot(body: unknown): NoahEsGrantItem[] {
  if (body != null && typeof body === 'object' && !Array.isArray(body)) {
    const requested = (body as Record<string, unknown>).requested
    if (requested != null && typeof requested === 'object' && !Array.isArray(requested)) {
      const items: NoahEsGrantItem[] = []
      for (const [name, status] of Object.entries(requested as Record<string, unknown>)) {
        if (!isStatus(status)) {
          continue
        }
        items.push({ name, status })
      }
      return items
    }
  }
  return collectGrantItems(body)
}

function readPatientManagement(
  value: unknown,
  requested: ReadonlySet<string>,
  byName: Map<string, NoahEsGrantItemStatus>,
): void {
  const name = NOAH_ES_PATIENT_MANAGEMENT_GRANT
  if (!requested.has(name) || byName.has(name) || !isStatus(value)) {
    return
  }
  byName.set(name, value)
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
    const nameRaw =
      record.field ??
      record.Field ??
      record.dataType ??
      record.DataType ??
      record.accessLevel ??
      record.AccessLevel
    if (!isStatus(access)) {
      continue
    }
    if (typeof nameRaw !== 'string' && typeof nameRaw !== 'number') {
      continue
    }
    const name = String(nameRaw)
    if (!requested.has(name) || byName.has(name)) {
      continue
    }
    byName.set(name, access)
  }
}
