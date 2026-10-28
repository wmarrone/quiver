/** Stay under MySQL's 65,535-placeholder limit, with room for the surrounding binds. */
const PLACEHOLDER_BUDGET = 60_000

export function chunkRows<T>(rows: readonly T[], placeholdersPerRow: number): T[][] {
  const size = Math.max(1, Math.floor(PLACEHOLDER_BUDGET / Math.max(1, placeholdersPerRow)))
  const chunks: T[][] = []
  for (let index = 0; index < rows.length; index += size) {
    chunks.push(rows.slice(index, index + size))
  }
  return chunks
}
