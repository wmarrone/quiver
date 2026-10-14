import {
  CDR_LIST_DEFAULT_PAGE_SIZE,
  CDR_LIST_MAX_PAGE_SIZE,
  type ListSortOrder,
} from '@quiver/types'

export type ParsedOffsetListQuery<K extends string> = {
  page: number
  pageSize: number
  sort: K
  order: ListSortOrder
  /** When true, the caller should omit LIMIT/OFFSET and treat this as one page. */
  all?: boolean
}

export type ParseOffsetListQueryResult<K extends string> =
  | { ok: true; value: ParsedOffsetListQuery<K> }
  | { ok: false; message: string }

/**
 * Parses `page`, `limit`, `sort`, and `order` for CDR offset lists.
 * Unknown sort keys fail closed (400) so we never filesort an unindexed column.
 */
export function parseOffsetListQuery<K extends string>(
  query: Record<string, unknown>,
  allowlist: readonly K[],
  defaults: { sort: K; order: ListSortOrder },
  opts?: { allowAll?: boolean },
): ParseOffsetListQueryResult<K> {
  const rawPage = query.page
  const pageParsed =
    rawPage == null || rawPage === ''
      ? 1
      : parseInt(typeof rawPage === 'string' || typeof rawPage === 'number' ? String(rawPage) : '', 10)
  if (!Number.isInteger(pageParsed) || pageParsed < 1) {
    return { ok: false, message: 'page must be a positive integer' }
  }

  const rawLimit = query.limit
  const wantAll =
    opts?.allowAll === true &&
    typeof rawLimit === 'string' &&
    rawLimit.trim().toLowerCase() === 'all'

  let pageSize = CDR_LIST_DEFAULT_PAGE_SIZE
  if (!wantAll) {
    const limitParsed =
      rawLimit == null || rawLimit === ''
        ? CDR_LIST_DEFAULT_PAGE_SIZE
        : parseInt(
            typeof rawLimit === 'string' || typeof rawLimit === 'number' ? String(rawLimit) : '',
            10,
          )
    if (!Number.isInteger(limitParsed) || limitParsed < 1) {
      return { ok: false, message: 'limit must be a positive integer' }
    }
    pageSize = Math.min(limitParsed, CDR_LIST_MAX_PAGE_SIZE)
  }

  const rawSort = typeof query.sort === 'string' ? query.sort.trim() : ''
  if (rawSort.length > 0 && !allowlist.includes(rawSort as K)) {
    return { ok: false, message: `sort must be one of: ${allowlist.join(', ')}` }
  }
  const sort = rawSort.length > 0 ? (rawSort as K) : defaults.sort

  const rawOrder = typeof query.order === 'string' ? query.order.trim().toUpperCase() : ''
  if (rawOrder.length > 0 && rawOrder !== 'ASC' && rawOrder !== 'DESC') {
    return { ok: false, message: 'order must be ASC or DESC' }
  }
  const order: ListSortOrder = rawOrder === 'ASC' || rawOrder === 'DESC' ? rawOrder : defaults.order

  if (wantAll) {
    return { ok: true, value: { page: 1, pageSize: 0, sort, order, all: true } }
  }
  return { ok: true, value: { page: pageParsed, pageSize, sort, order } }
}

export function offsetSkip(page: number, pageSize: number): number {
  return (page - 1) * pageSize
}
