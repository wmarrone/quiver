import { hmacHex } from '../hmac.js'
import { reasonDescription, type ReasonCode } from './reasons.js'

const HASH_CAP = 100
export const HIGH_SHARE = 0.01

export type QuarantineAction = 'blanked_to_null' | 'json_key_dropped'
export type WhereFound = 'preflight' | 'write'

export interface EdgeCaseColumn {
  table: string
  column: string
  reason_code: ReasonCode
  action: QuarantineAction
  rows_affected: number
  non_null_rows: number
  share: number
  where_found: WhereFound
  description: string
  high_share: boolean
}

export interface QuarantineHash {
  table: string
  column: string
  reason_code: ReasonCode
  hash: string
}

interface Bucket {
  table: string
  column: string
  reason: ReasonCode
  action: QuarantineAction
  where: WhereFound
  count: number
  nonNull: number
  hashes: string[]
  seen: Set<string>
}

function keyOf(table: string, column: string, reason: ReasonCode, where: WhereFound): string {
  return `${table}\u0000${column}\u0000${reason}\u0000${where}`
}

function compareText(left: readonly string[], right: readonly string[]): number {
  for (const [index, value] of left.entries()) {
    const other = right[index] ?? ''
    if (value < other) return -1
    if (value > other) return 1
  }
  return 0
}

/** In-memory quarantine record. Nothing here is written to the clone. */
export class QuarantineLedger {
  private readonly buckets = new Map<string, Bucket>()
  /** Same original id at preflight and write counts once. */
  private readonly seenIds = new Set<string>()
  /** How many buckets existed when the serial phases ended. */
  private sealed = Number.POSITIVE_INFINITY

  note(input: {
    table: string
    column: string
    reason: ReasonCode
    action: QuarantineAction
    where: WhereFound
    originalId?: string
    pepper?: string
    nonNull?: number
  }): void {
    if (input.originalId !== undefined) {
      const idKey = `${input.table}\u0000${input.column}\u0000${input.reason}\u0000${input.originalId}`
      if (this.seenIds.has(idKey)) return
      this.seenIds.add(idKey)
    }
    const key = keyOf(input.table, input.column, input.reason, input.where)
    const bucket = this.buckets.get(key) ?? {
      table: input.table,
      column: input.column,
      reason: input.reason,
      action: input.action,
      where: input.where,
      count: 0,
      nonNull: input.nonNull ?? 0,
      hashes: [],
      seen: new Set<string>(),
    }
    if (input.originalId !== undefined && bucket.seen.has(input.originalId)) return
    if (input.originalId !== undefined) bucket.seen.add(input.originalId)
    bucket.count += 1
    if (input.nonNull !== undefined) bucket.nonNull = input.nonNull
    if (
      input.originalId !== undefined &&
      input.pepper !== undefined &&
      bucket.hashes.length < HASH_CAP
    ) {
      bucket.hashes.push(
        hmacHex(input.pepper, ['quarantine', input.table, input.column, input.originalId]),
      )
    }
    this.buckets.set(key, bucket)
  }

  /** A checked column with nothing quarantined. Listed so the report includes the zero. */
  observe(table: string, column: string, reason: ReasonCode, nonNull: number): void {
    const key = keyOf(table, column, reason, 'preflight')
    if (this.buckets.has(key)) return
    this.buckets.set(key, {
      table,
      column,
      reason,
      action: 'blanked_to_null',
      where: 'preflight',
      count: 0,
      nonNull,
      hashes: [],
      seen: new Set<string>(),
    })
  }

  setNonNull(table: string, column: string, nonNull: number): void {
    for (const bucket of this.buckets.values()) {
      if (bucket.table === table && bucket.column === column) bucket.nonNull = nonNull
    }
  }

  /**
   * Buckets in a fixed order. Everything noted before `seal` keeps the order it was noted in, which
   * the serial phases make the same on every run. Buckets first noted after it come from phases
   * whose workers finish in any order, so they follow in sorted order.
   */
  private ordered(): Bucket[] {
    const all = [...this.buckets.values()]
    return [...all.slice(0, this.sealed), ...this.sortedTail(all)]
  }

  private sortedTail(all: readonly Bucket[]): Bucket[] {
    return all
      .slice(this.sealed)
      .sort((left, right) =>
        compareText(
          [left.table, left.column, left.reason, left.where],
          [right.table, right.column, right.reason, right.where],
        ),
      )
  }

  /** Marks the end of the serial phases. Call once, before the first parallel phase that notes. */
  seal(): void {
    this.sealed = this.buckets.size
  }

  columns(): EdgeCaseColumn[] {
    return this.ordered().map((bucket) => {
      const share = bucket.nonNull === 0 ? 0 : bucket.count / bucket.nonNull
      return {
        table: bucket.table,
        column: bucket.column,
        reason_code: bucket.reason,
        action: bucket.action,
        rows_affected: bucket.count,
        non_null_rows: bucket.nonNull,
        share,
        where_found: bucket.where,
        description: reasonDescription(bucket.reason),
        high_share: share > HIGH_SHARE,
      }
    })
  }

  hashes(): QuarantineHash[] {
    const all = [...this.buckets.values()]
    const tail = new Set(all.slice(this.sealed))
    const rows: QuarantineHash[] = []
    for (const bucket of this.ordered()) {
      // A bucket first noted after the seal came from a phase that ran in any order, so its list is sorted.
      const hashes = tail.has(bucket) ? [...bucket.hashes].sort() : bucket.hashes
      for (const hash of hashes) {
        rows.push({
          table: bucket.table,
          column: bucket.column,
          reason_code: bucket.reason,
          hash,
        })
      }
    }
    return rows
  }
}

/** Report file body. Counts and descriptions only. No hashes, raw values, or raw ids. */
export function edgeCaseReport(columns: readonly EdgeCaseColumn[]): {
  columns: Omit<EdgeCaseColumn, 'high_share'>[]
} {
  return {
    columns: columns.map((column) => ({
      table: column.table,
      column: column.column,
      reason_code: column.reason_code,
      action: column.action,
      rows_affected: column.rows_affected,
      non_null_rows: column.non_null_rows,
      share: column.share,
      where_found: column.where_found,
      description: column.description,
    })),
  }
}
