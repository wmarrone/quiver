import { DEVICE_TYPE_CODES } from '@quiver/definitions'
import {
  deliveredDateSql,
  deliveredDeviceBranchSql,
  deliveredInWindowSql,
  deliveredServiceBranchSql,
  deliveredUnverifiedBranchSql,
  netLineCentsSql,
  returnDollarsCentsSql,
  unitEligibleHaidLineSql,
} from '@quiver/definitions'
import { describe, expect, it } from 'vitest'
import { passesDeliverySql, plannerDeliveryWhere } from '../deliveredQuery'

describe('delivered query rule', () => {
  it('a device without delivered_at is not delivered, and a stamped device is', () => {
    const device = deliveredDeviceBranchSql()
    const codes = [...device.matchAll(/'([^']+)'/g)].map((match) => match[1])
    expect(codes).toEqual([...DEVICE_TYPE_CODES])
    expect(device).toContain('line.delivered_at IS NOT NULL')
    expect(passesDeliverySql()).toContain(device)
    expect(deliveredDeviceBranchSql()).not.toContain("'SVC'")
  })

  it('a completed visit delivers on the anchor, and a null anchor falls back to the scheduled day', () => {
    const service = deliveredServiceBranchSql()
    expect(service).toContain("visit.status = 'completed'")
    expect(service).toContain('visit.visit_anchor_date IS NOT NULL')
    expect(service).toContain('visit.scheduled_at IS NOT NULL')
    expect(service).not.toContain('arrived')
    expect(deliveredDateSql()).toContain(
      'COALESCE(visit.visit_anchor_date, DATE(visit.scheduled_at))',
    )
    const inWindow = deliveredInWindowSql({
      device: 'device_window',
      service: 'anchor_window',
      serviceScheduledFallback: 'scheduled_window',
      unverified: 'issued_window',
    })
    expect(inWindow).toContain('visit.visit_anchor_date IS NULL')
    expect(inWindow).toContain('scheduled_window')
    expect(inWindow.toLowerCase()).not.toMatch(/ended_at/)
  })

  it('an incomplete visit is not the service branch', () => {
    expect(deliveredServiceBranchSql()).not.toContain('ready')
    expect(deliveredUnverifiedBranchSql()).toContain('invoice.visit_id IS NULL')
    expect(deliveredUnverifiedBranchSql()).toContain('invoice.issued_at IS NOT NULL')
  })

  it('amounts are before tax, and pending return dollars stay zero', () => {
    expect(netLineCentsSql()).toContain('line_tax_cents')
    expect(returnDollarsCentsSql()).toBe('0')
  })

  it('a zero-dollar hearing-aid line can still be a unit, and a negative line cannot', () => {
    const units = unitEligibleHaidLineSql('line')
    expect(units).toContain('quantity > 0')
    expect(units).toContain('total_amount_cents >= 0')
    expect(units).toContain("type_code = 'HAID'")
  })

  it('the planner window compares bare columns', () => {
    const where = plannerDeliveryWhere('win')
    expect(where).toContain('line.delivered_at >= :winStart')
    expect(where).toContain('visit.visit_anchor_date')
    expect(where).toContain('visit.scheduled_at')
    expect(where).toContain('invoice.issued_at')
    expect(where).not.toContain('DATE(')
  })
})
