import type { Row } from '@tanstack/react-table'

/** Blank values stay last when the column is sorted in either direction. */
export function sortBlanksLast<T>(rowA: Row<T>, rowB: Row<T>, columnId: string): number {
  const a = rowA.getValue<string | null>(columnId)
  const b = rowB.getValue<string | null>(columnId)
  const aBlank = a == null || a.trim() === ''
  const bBlank = b == null || b.trim() === ''
  const desc =
    rowA
      .getAllCells()
      .find((cell) => cell.column.id === columnId)
      ?.column.getIsSorted() === 'desc'
  if (aBlank && bBlank) return 0
  if (aBlank) return desc ? -1 : 1
  if (bBlank) return desc ? 1 : -1
  if (a != null && b != null) {
    if (a < b) return -1
    if (a > b) return 1
  }
  return 0
}
