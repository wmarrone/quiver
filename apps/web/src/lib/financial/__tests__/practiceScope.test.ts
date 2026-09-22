import { describe, expect, it } from 'vitest'
import {
  financialDashboardScopeFromSearch,
  mergeFinancialListSearch,
  parseFinancialPracticeSlug,
  withFinancialPracticeSlug,
} from '../practiceScope'

describe('financial practice scope query helper', () => {
  it('parses a non-empty practiceSlug and ignores blanks', () => {
    expect(parseFinancialPracticeSlug('arrow')).toBe('arrow')
    expect(parseFinancialPracticeSlug('  ')).toBeUndefined()
    expect(parseFinancialPracticeSlug(null)).toBeUndefined()
  })

  it('reads scope from search params', () => {
    expect(financialDashboardScopeFromSearch(new URLSearchParams('practiceSlug=arrow'))).toEqual({
      practiceSlug: 'arrow',
    })
    expect(financialDashboardScopeFromSearch(new URLSearchParams())).toBeUndefined()
  })

  it('appends practiceSlug without dropping an existing path', () => {
    expect(withFinancialPracticeSlug('/financial/portfolio/invoiced', 'arrow')).toBe(
      '/financial/portfolio/invoiced?practiceSlug=arrow',
    )
    expect(withFinancialPracticeSlug('/financial/portfolio', undefined)).toBe('/financial/portfolio')
  })

  it('merges paging with practiceSlug instead of replacing it', () => {
    expect(
      mergeFinancialListSearch({
        page: 2,
        pageSize: 50,
        defaultPageSize: 25,
        practiceSlug: 'arrow',
      }),
    ).toEqual({ page: '2', limit: '50', practiceSlug: 'arrow' })
  })

  it('writes limit=all when the page-size sentinel is All', () => {
    expect(
      mergeFinancialListSearch({
        page: 3,
        pageSize: -1,
        defaultPageSize: 25,
        practiceSlug: 'arrow',
      }),
    ).toEqual({ page: '1', limit: 'all', practiceSlug: 'arrow' })
  })
})
