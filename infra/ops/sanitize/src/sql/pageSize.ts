/** Today's read page. Tests pass a handful of rows so a page boundary is crossed. */
export const DEFAULT_PAGE = 5000

/** A LIMIT value interpolated into SQL. Rejects anything that is not a small integer. */
export function sqlPage(pageSize?: number): number {
  const size = pageSize ?? DEFAULT_PAGE
  if (!Number.isInteger(size) || size < 1 || size > 100_000) throw new Error('page size')
  return size
}
