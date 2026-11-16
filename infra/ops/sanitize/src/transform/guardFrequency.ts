import { renderFake } from './fakeFormats.js'

export function applyMinCount5OrFake(input: {
  pepper: string
  table: string
  column: string
  values: readonly (string | null)[]
  maxLength: number | null
  unique: boolean
}): (string | null)[] {
  const counts = new Map<string, number>()
  for (const value of input.values) {
    if (value == null) continue
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return input.values.map((value) => fakeRare(value, counts, input))
}

export function replaceRareValue(
  value: string | null,
  counts: ReadonlyMap<string, number>,
  input: {
    pepper: string
    table: string
    column: string
    maxLength: number | null
    unique: boolean
  },
): string | null {
  return fakeRare(value, counts, input)
}

function fakeRare(
  value: string | null,
  counts: ReadonlyMap<string, number>,
  input: {
    pepper: string
    table: string
    column: string
    maxLength: number | null
    unique: boolean
  },
): string | null {
  if (value == null) return null
  const count = counts.get(value) as number
  if (count >= 5) return value
  return renderFake({
    format: 'opaque',
    pepper: input.pepper,
    table: input.table,
    column: input.column,
    value,
    maxLength: input.maxLength,
    unique: input.unique,
  })
}
