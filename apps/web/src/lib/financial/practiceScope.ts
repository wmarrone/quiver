import type { FinancialDashboardScopeQuery } from '@quiver/types'

export const FINANCIAL_PRACTICE_SLUG_PARAM = 'practiceSlug'

export function parseFinancialPracticeSlug(raw: string | null | undefined): string | undefined {
  const trimmed = raw?.trim() ?? ''
  return trimmed.length > 0 ? trimmed : undefined
}

export function financialDashboardScopeFromSearch(
  search: URLSearchParams,
): FinancialDashboardScopeQuery | undefined {
  const practiceSlug = parseFinancialPracticeSlug(search.get(FINANCIAL_PRACTICE_SLUG_PARAM))
  return practiceSlug != null ? { practiceSlug } : undefined
}

export function withFinancialPracticeSlug(path: string, practiceSlug?: string): string {
  if (practiceSlug == null || practiceSlug.length === 0) return path
  const url = new URL(path, 'https://quiver.local')
  url.searchParams.set(FINANCIAL_PRACTICE_SLUG_PARAM, practiceSlug)
  return `${url.pathname}${url.search}`
}

export function mergeFinancialListSearch(args: {
  page: number
  pageSize: number
  defaultPageSize: number
  practiceSlug?: string
}): Record<string, string> {
  const all = args.pageSize < 1
  const params: Record<string, string> = { page: all ? '1' : String(args.page) }
  if (all) params.limit = 'all'
  else if (args.pageSize !== args.defaultPageSize) params.limit = String(args.pageSize)
  if (args.practiceSlug != null && args.practiceSlug.length > 0) {
    params[FINANCIAL_PRACTICE_SLUG_PARAM] = args.practiceSlug
  }
  return params
}
