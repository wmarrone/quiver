import { updateColumnPage } from '../sql/batchUpdate.js'
import type { Digest, FakeFormat } from './fakeFormats.js'
import { renderFake } from './fakeFormats.js'

export type { Digest } from './fakeFormats.js'

export const COLLISION_COUNTER_MAX = 32

export function fitToMaxLength(value: string, maxLength: number | null | undefined): string {
  if (maxLength == null) return value
  if (value.length > maxLength) throw new Error('scrub_fake value exceeds CHARACTER_MAXIMUM_LENGTH')
  return value
}

/** Try the counter-less fake, then counters 1..32. The next attempt throws. */
export function resolveCollision(
  render: (counter?: number) => string,
  taken: (fake: string) => boolean,
): string {
  const first = render(undefined)
  if (!taken(first)) return first
  for (let n = 1; n <= COLLISION_COUNTER_MAX; n += 1) {
    const next = render(n)
    if (!taken(next)) return next
  }
  throw new Error('scrub_fake collision attempts exhausted')
}

export interface ScrubRow {
  id: string
  value: string | null
  scopeKey?: string
  emailDomain?: string
}

export interface ScrubBatchInput {
  pepper: string
  table: string
  column: string
  format: FakeFormat
  maxLength?: number | null
  unique?: boolean
  rows: readonly ScrubRow[]
  existingByScope?: ReadonlyMap<string, ReadonlySet<string>>
  digest?: Digest
}

function assertSqlIdent(name: string): void {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('unsafe SQL identifier')
}

function renderFitted(
  input: ScrubBatchInput,
  row: ScrubRow,
  value: string,
  counter?: number,
): string {
  const rendered = renderFake({
    format: input.format,
    pepper: input.pepper,
    table: input.table,
    column: input.column,
    value,
    counter,
    maxLength: input.maxLength,
    unique: input.unique,
    emailDomain: row.emailDomain,
    digest: input.digest,
  })
  return fitToMaxLength(rendered, input.maxLength)
}

function fakeIsTaken(
  scope: string,
  fake: string,
  ownValue: string,
  assigned: ReadonlyMap<string, ReadonlySet<string>>,
  existing: ScrubBatchInput['existingByScope'],
): boolean {
  if (assigned.get(scope)?.has(fake)) return true
  const prior = existing?.get(scope)
  return prior != null && prior.has(fake) && fake !== ownValue
}

function scrubOne(
  input: ScrubBatchInput,
  row: ScrubRow,
  assigned: Map<string, Set<string>>,
): string | null {
  const source = row.value
  if (source == null) return null
  if (source === '') return ''
  if (input.unique !== true) return renderFitted(input, row, source)
  const scope = row.scopeKey ?? ''
  const chosen = resolveCollision(
    (counter) => renderFitted(input, row, source, counter),
    (fake) => fakeIsTaken(scope, fake, source, assigned, input.existingByScope),
  )
  const set = assigned.get(scope) ?? new Set<string>()
  set.add(chosen)
  assigned.set(scope, set)
  return chosen
}

export function scrubBatch(input: ScrubBatchInput): Map<string, string | null> {
  const assigned = new Map<string, Set<string>>()
  const out = new Map<string, string | null>()
  for (const row of input.rows) out.set(row.id, scrubOne(input, row, assigned))
  return out
}

export async function updateScrubbedValues(
  query: (sql: string, params: readonly unknown[]) => Promise<void>,
  table: string,
  column: string,
  idColumn: string,
  assignments: readonly { id: string; value: string | null }[],
): Promise<void> {
  assertSqlIdent(table)
  assertSqlIdent(column)
  assertSqlIdent(idColumn)
  await updateColumnPage(query, table, column, idColumn, assignments)
}
