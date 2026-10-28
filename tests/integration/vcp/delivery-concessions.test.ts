import { afterAll, expect, it, vi } from 'vitest'

vi.mock('../../../apps/api/src/services/metrics/priceConcessionTypes', () => ({
  priceConcessionAdjustmentTypes: () => ['courtesy'],
}))

import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { queryAtpSharesByLocation } from '../../../apps/api/src/services/metrics/deliveredEvents'
import { queryRevenueByLocationMonthly } from '../../../apps/api/src/services/metrics/revenueByLocationMonth'
import { computeAverageTransactionPriceActual } from '../../../apps/api/src/services/vcp/vcpPlannerAverageTransactionPriceActuals'
import { queryTpaEconomicsByLocation } from '../../../apps/api/src/services/vcp/vcpPlannerTpaEconomicsActuals'
import { describeDb } from '../setup'
import {
  deleteDeliveryFixtures,
  seedAdjustment,
  seedDeliveryPractice,
  seedFeeRole,
  seedInvoice,
  seedVisit,
  septemberWindow,
  type DeliveryFixture,
} from './deliveryFixture'
import type { TrailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'

const SEP_15 = new Date('2026-09-15T15:00:00.000Z')
const SEP_20 = new Date('2026-09-20T15:00:00.000Z')
const OCT_05 = new Date('2026-10-05T15:00:00.000Z')

function windowThrough(salesThroughDateExclusive: string): TrailingMonthWindow {
  return { ...septemberWindow(), salesThroughDateExclusive }
}

async function septemberRevenue(fx: DeliveryFixture, window = septemberWindow()): Promise<number> {
  const rows = (
    await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window,
    })
  ).rows
  return rows.filter((row) => row.month === 9).reduce((sum, row) => sum + row.revenueCents, 0)
}

describeDb('price concessions on the delivery rule', () => {
  afterAll(deleteDeliveryFixtures)

  it('drops a concession on an invoice with no active lines and on a non-countable invoice', async () => {
    const fx = await seedDeliveryPractice('dropped')
    const empty = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15, deactivated: true },
      ],
    })
    await seedAdjustment(fx, {
      invoiceId: empty.invoiceId,
      adjustedAt: SEP_20,
      cents: -500,
      adjustmentType: 'courtesy',
    })
    const draft = await seedInvoice(fx, {
      issuedAt: SEP_15,
      status: 'draft',
      lines: [{ typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: draft.invoiceId,
      adjustedAt: SEP_20,
      cents: -500,
      adjustmentType: 'courtesy',
    })
    const kept = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: kept.invoiceId,
      adjustedAt: SEP_20,
      cents: -500,
      adjustmentType: 'write_off',
    })
    expect(await septemberRevenue(fx)).toBe(8_000)
  })

  it('applies a no-line courtesy concession and ignores one posted after as-of', async () => {
    const fx = await seedDeliveryPractice('noline')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_15 },
        { typeCode: 'HAID', cents: 20_000, quantity: 1, deliveredAt: SEP_15 },
      ],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: null,
      adjustedAt: SEP_20,
      cents: -300,
      adjustmentType: 'courtesy',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: null,
      adjustedAt: OCT_05,
      cents: -9_000,
      adjustmentType: 'courtesy',
    })
    expect(await septemberRevenue(fx)).toBe(29_700)
    expect(await septemberRevenue(fx, windowThrough('2026-09-20'))).toBe(30_000)
  })

  it('moves a closed month ATP when a later concession is inside the as-of day', async () => {
    const fx = await seedDeliveryPractice('later')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 20_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[0],
      adjustedAt: SEP_20,
      cents: -2_000,
      adjustmentType: 'courtesy',
    })
    const withConcession = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const beforeConcession = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: windowThrough('2026-09-20'),
    })
    const price = (rows: typeof withConcession) =>
      computeAverageTransactionPriceActual(
        rows.reduce((sum, row) => sum + row.weightedCents, 0),
        rows.reduce((sum, row) => sum + row.shareSum, 0),
      )
    expect(price(withConcession)).toBe(180)
    expect(price(beforeConcession)).toBe(200)
  })

  it('does not count a fitting fee that a concession nets to zero', async () => {
    const fx = await seedDeliveryPractice('fee-zero')
    await seedFeeRole(fx, 'TPA fit', 'tpa_fitting_fee')
    const visit = await seedVisit(fx, {
      scheduledAt: SEP_15,
      status: 'completed',
      anchor: '2026-09-15',
    })
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      visitId: visit.id,
      lines: [{ typeCode: 'FEE', cents: 500, description: 'TPA fit' }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[0],
      adjustedAt: SEP_20,
      cents: -500,
      adjustmentType: 'courtesy',
    })
    const rows = await queryTpaEconomicsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows.reduce((sum, row) => sum + row.fitCount, 0)).toBe(0)
    expect(rows.reduce((sum, row) => sum + row.fitCents, 0)).toBe(0)
  })
})
