import { useEffect, useMemo, useState } from 'react'

export type ClientPaginationResult<T> = {
  page: number
  pageSize: number
  pageCount: number
  pageItems: T[]
  totalCount: number
  setPage: (page: number) => void
  canPrevious: boolean
  canNext: boolean
  goPrevious: () => void
  goNext: () => void
}

/**
 * Client-side page slicing for admin lists that already hold a complete array.
 * Pass `resetKey` (e.g. filter string) so the page index resets when filters change.
 */
export function useClientPagination<T>(
  items: readonly T[],
  options?: { pageSize?: number; resetKey?: string | number | boolean },
): ClientPaginationResult<T> {
  const pageSize = options?.pageSize ?? 25
  const [page, setPage] = useState(0)

  useEffect(() => {
    setPage(0)
  }, [options?.resetKey, pageSize])

  const totalCount = items.length
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize))
  const safePage = Math.min(page, pageCount - 1)

  const pageItems = useMemo(
    () => items.slice(safePage * pageSize, safePage * pageSize + pageSize),
    [items, safePage, pageSize],
  )

  return {
    page: safePage,
    pageSize,
    pageCount,
    pageItems,
    totalCount,
    setPage,
    canPrevious: safePage > 0,
    canNext: safePage < pageCount - 1,
    goPrevious: () => setPage((p) => Math.max(0, p - 1)),
    goNext: () => setPage((p) => Math.min(pageCount - 1, p + 1)),
  }
}
