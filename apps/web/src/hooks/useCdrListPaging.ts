import {
  CDR_LIST_DEFAULT_PAGE_SIZE,
  CDR_LIST_MAX_PAGE_SIZE,
  type ListSortOrder,
} from '@quiver/types'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

export const CDR_TABLE_PAGE_SIZE_OPTIONS = [25, 50, 100] as const

export type CdrListPaging = {
  page: number
  pageSize: number
  sort: string
  order: ListSortOrder
}

export type SetCdrListPaging = (
  patch: Partial<CdrListPaging>,
  navigate?: { replace?: boolean },
) => void

export function useCdrListPaging(defaults: {
  sort: string
  order: ListSortOrder
  pageSize?: number
}): {
  paging: CdrListPaging
  setPaging: SetCdrListPaging
} {
  const [params, setParams] = useSearchParams()
  const defaultSize = defaults.pageSize ?? CDR_LIST_DEFAULT_PAGE_SIZE

  const rawPage = parseInt(params.get('page') ?? '1', 10)
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
  const rawSize = parseInt(params.get('pageSize') ?? String(defaultSize), 10)
  const pageSize =
    Number.isInteger(rawSize) && rawSize > 0
      ? Math.min(rawSize, CDR_LIST_MAX_PAGE_SIZE)
      : defaultSize
  const sort = params.get('sort') ?? defaults.sort
  const rawOrder = (params.get('order') ?? defaults.order).toUpperCase()
  const order: ListSortOrder = rawOrder === 'ASC' ? 'ASC' : 'DESC'

  const setPaging = useCallback<SetCdrListPaging>(
    (patch, navigate) => {
      setParams(
        (prev) => {
          const rawPage = parseInt(prev.get('page') ?? '1', 10)
          const currentPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
          const rawSize = parseInt(prev.get('pageSize') ?? String(defaultSize), 10)
          const currentSize =
            Number.isInteger(rawSize) && rawSize > 0
              ? Math.min(rawSize, CDR_LIST_MAX_PAGE_SIZE)
              : defaultSize
          const currentSort = prev.get('sort') ?? defaults.sort
          const rawOrder = (prev.get('order') ?? defaults.order).toUpperCase()
          const currentOrder: ListSortOrder = rawOrder === 'ASC' ? 'ASC' : 'DESC'
          const next = new URLSearchParams(prev)
          const merged: CdrListPaging = {
            page: patch.page ?? currentPage,
            pageSize: patch.pageSize ?? currentSize,
            sort: patch.sort ?? currentSort,
            order: patch.order ?? currentOrder,
          }
          if (merged.page <= 1) next.delete('page')
          else next.set('page', String(merged.page))
          if (merged.pageSize === defaultSize) next.delete('pageSize')
          else next.set('pageSize', String(merged.pageSize))
          if (merged.sort === defaults.sort) next.delete('sort')
          else next.set('sort', merged.sort)
          if (merged.order === defaults.order) next.delete('order')
          else next.set('order', merged.order)
          return next
        },
        { replace: navigate?.replace === true },
      )
    },
    [defaultSize, defaults.order, defaults.sort, setParams],
  )

  return { paging: { page, pageSize, sort, order }, setPaging }
}

/**
 * Reset to page 1 when search/filters change — not when `setPaging` itself
 * gets a new identity. `useSearchParams`' setter changes after every URL
 * write, which would otherwise bounce page 2 straight back to page 1.
 */
export function useResetCdrPageWhenFiltersChange(
  setPaging: SetCdrListPaging,
  filters: Record<string, unknown>,
): void {
  const key = JSON.stringify(filters)
  const prevKey = useRef<string | null>(null)
  const setPagingRef = useRef(setPaging)
  setPagingRef.current = setPaging
  useEffect(() => {
    if (prevKey.current == null) {
      prevKey.current = key
      return
    }
    if (prevKey.current === key) return
    prevKey.current = key
    setPagingRef.current({ page: 1 }, { replace: true })
  }, [key])
}

/** Replace a stale `?page=` that sits past the last page after total shrinks. */
export function useClampCdrPageToTotal(
  paging: CdrListPaging,
  setPaging: SetCdrListPaging,
  total: number | undefined,
): void {
  const setPagingRef = useRef(setPaging)
  setPagingRef.current = setPaging
  useEffect(() => {
    if (total == null || !Number.isFinite(total) || total < 0) return
    const last = Math.max(1, Math.ceil(total / paging.pageSize))
    if (paging.page > last) {
      setPagingRef.current({ page: last }, { replace: true })
    }
  }, [total, paging.page, paging.pageSize])
}

/** Local page/sort for patient-detail cards. Resets to page 1 when the patient changes. */
export function useCdrCardListPaging(patientSlug: string): {
  page: number
  setPage: (page: number) => void
  pageSize: number
  setPageSize: (pageSize: number) => void
  order: ListSortOrder
  setOrder: (order: ListSortOrder) => void
} {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [order, setOrder] = useState<ListSortOrder>('DESC')
  useEffect(() => {
    setPage(1)
  }, [patientSlug])
  return { page, setPage, pageSize, setPageSize, order, setOrder }
}

export function useClampLocalPage(
  page: number,
  pageSize: number,
  total: number | undefined,
  setPage: (page: number) => void,
): void {
  useEffect(() => {
    if (total == null || !Number.isFinite(total) || total < 0) return
    const last = Math.max(1, Math.ceil(total / pageSize))
    if (page > last) setPage(last)
  }, [page, pageSize, total, setPage])
}

/** Keep previous rows only when filters/sort (not page) are unchanged. */
export function keepPreviousPageIfFiltersMatch<TData, TQuery extends Record<string, unknown>>(
  current: TQuery,
  filterKeys: readonly (keyof TQuery)[],
): (
  previousData: TData | undefined,
  previousQuery: { queryKey: unknown[] } | undefined,
) => TData | undefined {
  return (previousData, previousQuery) => {
    if (previousData == null || previousQuery == null) return undefined
    const prev = previousQuery.queryKey[1]
    if (prev == null || typeof prev !== 'object') return undefined
    const prevQuery = prev as TQuery
    for (const key of filterKeys) {
      if (prevQuery[key] !== current[key]) return undefined
    }
    return previousData
  }
}
