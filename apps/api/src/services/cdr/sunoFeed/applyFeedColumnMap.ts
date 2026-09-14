import {
  parseSunoCsvBoolean,
  parseSunoCsvDateToIso,
  parseSunoCsvDateToUtcDate,
  parseSunoCsvMoneyToCents,
} from '../../../cdr/adapters/suno/sunoCsvValueParsers'
import { cellAt, headerIndex, nonemptyCell, setIfPresent } from './csvRow'
import { canonicalizeJson } from '../../../cdr/adapters/suno/sunoPatientHashRecipe'
import { createHash } from 'node:crypto'

export type FeedValueKind = 'string' | 'numericId' | 'money' | 'date' | 'dateOnly' | 'boolean'

export type FeedColumnMapEntry<K extends string = string> = {
  header: string
  field?: K
  value?: FeedValueKind
  hash: boolean
  /** Stable hash payload key when it must not follow the exact header. */
  hashKey?: string
}

export function parseFeedCell(kind: FeedValueKind, raw: string): unknown {
  switch (kind) {
    case 'string':
      return raw
    case 'numericId':
      return /^\d+$/.test(raw) ? raw : undefined
    case 'money': {
      const cents = parseSunoCsvMoneyToCents(raw)
      return cents != null ? String(cents) : undefined
    }
    case 'date':
      return parseSunoCsvDateToUtcDate(raw) ?? undefined
    case 'dateOnly':
      return parseSunoCsvDateToIso(raw) ?? undefined
    case 'boolean':
      return parseSunoCsvBoolean(raw) ?? undefined
    default: {
      const _exhaustive: never = kind
      return _exhaustive
    }
  }
}

export function applyFeedColumnMap<K extends string>(
  out: Record<string, unknown>,
  fields: readonly string[],
  index: Map<string, number>,
  map: readonly FeedColumnMapEntry<K>[],
): void {
  for (const col of map) {
    if (col.field == null || col.value == null) continue
    const raw = nonemptyCell(fields, index, col.header)
    if (raw == null) continue
    setIfPresent(out, col.field, parseFeedCell(col.value, raw))
  }
}

export function hashHeadersFromMap(map: readonly FeedColumnMapEntry[]): readonly string[] {
  return map.filter((c) => c.hash).map((c) => c.header)
}

export function hashFeedRowFromMap(
  headers: readonly string[],
  fields: readonly string[],
  map: readonly FeedColumnMapEntry[],
  version: number,
): { hex: string; hashVersion: number } {
  const index = headerIndex(headers)
  const input: Record<string, string> = {}
  for (const col of map) {
    if (!col.hash) continue
    input[col.hashKey ?? col.header] = cellAt(fields, index, col.header)
  }
  const hex = createHash('sha256').update(JSON.stringify(canonicalizeJson(input))).digest('hex')
  return { hex, hashVersion: version }
}
