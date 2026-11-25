import type { MapEntry } from '../map/mapSchema.js'
import type { PackSource } from '../pack/packDump.js'
import { logInfo } from '../log.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import {
  orphanAbort,
  orphanAction,
  orphanLimit,
  rejectClear,
  type OrphanTally,
} from './orphanPolicy.js'
import { AUDIT_RESOURCE_DOMAINS } from './codebooks.js'

export function auditDomain(resourceType: string): string {
  return AUDIT_RESOURCE_DOMAINS[resourceType] ?? 'audit_unlisted'
}

export interface PolyScope {
  source: PackSource
  live: ReadonlySet<string>
  permuted: ReadonlySet<string>
  rows: number
}

export function missingDomain(scope: PolyScope, domain: string, loaded: number): boolean {
  return loaded === 0 && scope.live.has(domain) && !scope.permuted.has(domain)
}

export function orphanDecision(
  entry: MapEntry,
  scope: PolyScope,
  count: number,
  hasForeignKey: boolean,
): 'clear' | 'delete_row' | 'none' {
  const action = orphanAction(entry, scope.source, hasForeignKey)
  const column = entry.column ?? ''
  if (count > orphanLimit(entry, scope.rows)) orphanAbort(entry.table, column, count)
  if (action === 'fail' && count > 0) orphanAbort(entry.table, column, count)
  return action === 'fail' ? 'none' : action
}

/** Refuses a clear the schema forbids. Runs before any orphan write, as it did when the writes were whole-table. */
export function checkOrphanWrite(
  entry: MapEntry,
  count: number,
  action: 'clear' | 'delete_row' | 'none',
  schema?: LiveSchema,
): void {
  if (count === 0 || action === 'none' || schema === undefined) return
  rejectClear({ entry, domain: entry.remap_domain ?? entry.table, sentinel: false }, schema, action)
}

export function orphanTally(
  entry: MapEntry,
  count: number,
  action: 'clear' | 'delete_row' | 'none',
): OrphanTally | undefined {
  if (count === 0 || action === 'none') return undefined
  const column = entry.column ?? ''
  logInfo(`orphan foreign key ${entry.table}.${column}`, { count })
  return {
    table: entry.table,
    column,
    cleared: action === 'clear' ? count : 0,
    deleted: action === 'delete_row' ? count : 0,
  }
}
