import { describe, expect, it } from 'vitest'
import {
  RETURN_DOLLAR_MODE,
  adjustmentBucketSql,
  adjustmentRoleJoinSql,
  nettedAdjustmentSql,
  deliveredDateSql,
  deliveredDeviceBranchSql,
  deliveredInWindowSql,
  netLineCentsSql,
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
      nettedAdjustmentSql(),
      adjustmentRoleJoinSql(),
      adjustmentBucketSql(),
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

  it('nets every live sale-attached adjustment and classifies the rest as other', () => {
    const net = nettedAdjustmentSql('adj', 'invoice')
    expect(net).toContain('adj.deactivated_at IS NULL')
    expect(net).toContain('invoice.org_id = adj.org_id')
    expect(net).toContain('line.invoice_id = invoice.id')
    expect(net).toContain('line.org_id = invoice.org_id')
    expect(net).not.toContain('adjustment_type IN')
    const join = adjustmentRoleJoinSql('adj', 'map')
    expect(join).toContain('map.org_id = adj.org_id')
    expect(join).toContain('map.adjustment_type = adj.adjustment_type')
    expect(adjustmentBucketSql('adj', 'map')).toContain("ELSE 'other'")
    expect(() => nettedAdjustmentSql('adj;drop', 'invoice')).toThrow(/SQL alias/)
  })

  it('uses the return date, then the exchange date', () => {
    const sql = returnedDateSql()
    expect(sql.indexOf('returned_at')).toBeLessThan(sql.indexOf('exchanged_at'))
    expect(returnedInWindowSql({ returned: 'r', exchanged: 'e' })).toContain(
      'line.returned_at IS NULL',
    )
  })
})
