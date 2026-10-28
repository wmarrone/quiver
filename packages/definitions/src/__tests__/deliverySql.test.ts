import { describe, expect, it } from 'vitest'
import {
  PRICE_CONCESSION_ADJUSTMENT_TYPES,
  RETURN_DOLLAR_MODE,
  deliveredDateSql,
  deliveredDeviceBranchSql,
  deliveredInWindowSql,
  netLineCentsSql,
  priceConcessionTypeSql,
  returnDollarsCentsSql,
  returnedDateSql,
  returnedInWindowSql,
  unitEligibleHaidLineSql,
} from '../index.js'

function assertNoBinds(sql: string): void {
  expect(sql).not.toContain('?')
  expect(sql).not.toMatch(/:[A-Za-z]/)
}

describe('delivery SQL fragments', () => {
  it('inlines catalog codes and takes no binds', () => {
    const fragments = [
      deliveredDeviceBranchSql(),
      deliveredDateSql(),
      deliveredInWindowSql({
        device: 'device_window',
        service: 'service_window',
        serviceScheduledFallback: 'service_fallback_window',
        unverified: 'unverified_window',
      }),
      returnedDateSql(),
      returnedInWindowSql({ returned: 'returned_window', exchanged: 'exchanged_window' }),
      netLineCentsSql(),
      unitEligibleHaidLineSql(),
      returnDollarsCentsSql(),
      priceConcessionTypeSql(),
    ]
    for (const sql of fragments) assertNoBinds(sql)
    expect(deliveredDeviceBranchSql()).toContain('line.delivered_at')
    expect(deliveredDeviceBranchSql()).toContain("'HAID'")
    expect(deliveredDateSql()).toContain('visit.visit_anchor_date')
    expect(deliveredDateSql()).toContain('DATE(visit.scheduled_at)')
    expect(unitEligibleHaidLineSql()).toContain("type_code = 'HAID'")
    expect(unitEligibleHaidLineSql()).toContain('quantity > 0')
    expect(unitEligibleHaidLineSql()).toContain('total_amount_cents >= 0')
  })

  it('treats a null line tax as zero', () => {
    expect(netLineCentsSql()).toContain('COALESCE(line.line_tax_cents, 0)')
  })

  it('returns no return dollars until the export check', () => {
    expect(RETURN_DOLLAR_MODE).toBe('pending-export')
    expect(returnDollarsCentsSql()).toBe('0')
    expect(returnDollarsCentsSql('negative-line')).toBe('0')
    expect(returnDollarsCentsSql('returned-at')).toContain('-1 *')
    expect(returnDollarsCentsSql('returned-at')).toContain('line_tax_cents')
  })

  it('matches no concession type while the list is empty', () => {
    expect(PRICE_CONCESSION_ADJUSTMENT_TYPES).toEqual([])
    expect(priceConcessionTypeSql()).toBe('1=0')
    expect(priceConcessionTypeSql('adj', ['courtesy'])).toBe("adj.adjustment_type IN ('courtesy')")
  })

  it('uses the return date, then the exchange date', () => {
    const sql = returnedDateSql()
    expect(sql.indexOf('returned_at')).toBeLessThan(sql.indexOf('exchanged_at'))
    expect(returnedInWindowSql({ returned: 'r', exchanged: 'e' })).toContain(
      'line.returned_at IS NULL',
    )
  })
})
