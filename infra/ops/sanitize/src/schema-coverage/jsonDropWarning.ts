/** One recorded drop. The path is a mapped ancestor, never a key taken from the document. */
export interface JsonKeyDrop {
  table: string
  column: string
  path: string
  count: number
}

/** Tests assert this literal. A column stores at most this many entries. */
export const JSON_KEY_DROP_CAP = 20

function byPath(left: readonly [string, number], right: readonly [string, number]): number {
  if (left[0] < right[0]) return -1
  if (left[0] > right[0]) return 1
  return 0
}

/**
 * Caps a column's tallies. Ancestors are sorted by path. Past the cap, the first 19 stay and
 * every remaining count folds into `<column>.<other>`.
 */
export function capJsonKeyDrops(
  table: string,
  column: string,
  counts: ReadonlyMap<string, number>,
): JsonKeyDrop[] {
  const sorted = [...counts.entries()].sort(byPath)
  const overflowPath = `${column}.<other>`
  let rows = sorted
  if (sorted.length > JSON_KEY_DROP_CAP) {
    const kept = sorted.slice(0, JSON_KEY_DROP_CAP - 1)
    let extra = 0
    for (const [, count] of sorted.slice(JSON_KEY_DROP_CAP - 1)) extra += count
    const existing = kept.find((row) => row[0] === overflowPath)
    if (existing !== undefined) existing[1] += extra
    else kept.push([overflowPath, extra])
    rows = kept.sort(byPath)
  }
  return rows.map(([path, count]) => ({ table, column, path, count }))
}
