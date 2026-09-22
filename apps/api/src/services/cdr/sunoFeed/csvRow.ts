import { normalizeSunoHeaderName } from '@quiver/types'
import { parseSunoCsvBoolean } from '../../../cdr/adapters/suno/sunoCsvValueParsers'

export function headerIndex(headers: readonly string[]): Map<string, number> {
  const index = new Map<string, number>()
  headers.forEach((name, i) => {
    index.set(normalizeSunoHeaderName(name), i)
  })
  return index
}

export function cellAt(
  fields: readonly string[],
  index: Map<string, number>,
  header: string,
): string {
  const i = index.get(normalizeSunoHeaderName(header))
  if (i == null) return ''
  return (fields[i] ?? '').trim()
}

/** CSV practice_id vs the org's claimed Suno practice id. Empty is a miss. */
export function feedRowPracticeIdEquals(
  fields: readonly string[],
  index: Map<string, number>,
  claimedPracticeId: string,
): boolean {
  if (claimedPracticeId.length === 0) return false
  return (
    cellAt(fields, index, 'practice_id') === claimedPracticeId ||
    cellAt(fields, index, 'Practice Id') === claimedPracticeId
  )
}

/** Empty cell → key stays off the partial. */
export function nonemptyCell(
  fields: readonly string[],
  index: Map<string, number>,
  header: string,
): string | undefined {
  const v = cellAt(fields, index, header)
  return v.length > 0 ? v : undefined
}

export function numIdCell(
  fields: readonly string[],
  index: Map<string, number>,
  header: string,
): string | undefined {
  const v = nonemptyCell(fields, index, header)
  if (v == null) return undefined
  if (!/^\d+$/.test(v)) return undefined
  return v
}

export function booleanCell(
  fields: readonly string[],
  index: Map<string, number>,
  header: string,
): boolean | undefined {
  const v = nonemptyCell(fields, index, header)
  if (v == null) return undefined
  const parsed = parseSunoCsvBoolean(v)
  return parsed ?? undefined
}

export function setIfPresent(out: Record<string, unknown>, key: string, value: unknown): void {
  if (value !== undefined) out[key] = value
}
