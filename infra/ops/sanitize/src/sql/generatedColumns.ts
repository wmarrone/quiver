import { isGeneratedExtra, type LiveColumn } from '../schema-coverage/liveSchema.js'

export function generatedNames(columns: readonly LiveColumn[], table: string): Set<string> {
  const names = new Set<string>()
  for (const column of columns) {
    if (column.table === table && isGeneratedExtra(column.extra)) names.add(column.column)
  }
  return names
}

export function omitGenerated(
  table: string,
  names: readonly string[],
  columns: readonly LiveColumn[],
): string[] {
  const generated = generatedNames(columns, table)
  return names.filter((name) => !generated.has(name))
}
