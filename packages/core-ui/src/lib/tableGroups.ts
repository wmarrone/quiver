import type { TableEdge } from '../components/ui/table'

/** Collapse consecutive columns that share a group into colSpan bands. */
export function groupSpans<T, G>(
  cols: readonly T[],
  getGroup: (col: T) => G,
): { group: G; span: number }[] {
  const out: { group: G; span: number }[] = []
  for (const col of cols) {
    const group = getGroup(col)
    const last = out[out.length - 1]
    if (last != null && Object.is(last.group, group)) {
      last.span += 1
    } else {
      out.push({ group, span: 1 })
    }
  }
  return out
}

/** Vertical rule placement for a column relative to its neighbors' groups. */
export function groupEdge<T, G>(
  cols: readonly T[],
  index: number,
  getGroup: (col: T) => G,
): TableEdge {
  const col = cols[index]
  if (col == null) return 'none'
  const group = getGroup(col)
  const isStart = index === 0 || !Object.is(getGroup(cols[index - 1]!), group)
  const isEnd = index === cols.length - 1 || !Object.is(getGroup(cols[index + 1]!), group)
  if (isStart && isEnd) return 'both'
  if (isStart) return 'start'
  if (isEnd) return 'end'
  return 'none'
}
