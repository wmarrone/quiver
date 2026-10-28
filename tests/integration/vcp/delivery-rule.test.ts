import { DEVICE_TYPE_CODES } from '@quiver/definitions'
import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { FinancialMonthToDateService } from '../../../apps/api/src/services/financial/financialMonthToDateService'
import {
  queryAtpSharesByLocation,
  queryDeliveredByLocationMonth,
} from '../../../apps/api/src/services/metrics/deliveredEvents'
import { queryRevenueByLocationMonthly } from '../../../apps/api/src/services/metrics/revenueByLocationMonth'
import type { TrailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'
import { computeAverageTransactionPriceActual } from '../../../apps/api/src/services/vcp/vcpPlannerAverageTransactionPriceActuals'
import { queryTpaEconomicsByLocation } from '../../../apps/api/src/services/vcp/vcpPlannerTpaEconomicsActuals'
import { describeDb } from '../setup'
import {
  augustSeptemberWindow,
  deleteDeliveryFixtures,
  seedAdjustment,
  seedDeliveryPractice,
  seedFeeRole,
  seedInvoice,
  seedLocation,
  seedVisit,
  septemberWindow,
} from './deliveryFixture'

const AS_OF = new Date('2026-10-01T04:00:00.000Z')
const SEP_01 = new Date('2026-09-01T15:00:00.000Z')
const SEP_15 = new Date('2026-09-15T15:00:00.000Z')
const SEP_20 = new Date('2026-09-20T15:00:00.000Z')
const AUG_15 = new Date('2026-08-15T15:00:00.000Z')
const OCT_02 = new Date('2026-10-02T15:00:00.000Z')

describeDb('delivery rule', () => {
  afterAll(deleteDeliveryFixtures)

  it('ties one location and one closed month with no concessions to the Delivered card', async () => {
    const fx = await seedDeliveryPractice('tie')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    const revenue = (
      await queryRevenueByLocationMonthly(AppDataSource, {
        orgIds: [fx.org.id],
        window: septemberWindow(),
      })
    ).rows
    const planner = revenue
      .filter((row) => row.locationId === fx.location.id && row.month === 9)
      .reduce((sum, row) => sum + row.revenueCents, 0)
    const mtd = await new FinancialMonthToDateService(AppDataSource).getMonthToDate(
      fx.org.id,
      'practice',
      { asOf: AS_OF },
    )
    expect(planner).toBe(10_000)
    expect(mtd.totals.deliveredCents).toBe(String(planner))
  })

  it('excludes an undelivered device and counts a later delivery in the delivery month', async () => {
    const fx = await seedDeliveryPractice('later')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 4_000, quantity: 1 },
        { typeCode: 'HAID', cents: 6_000, quantity: 1, deliveredAt: OCT_02 },
      ],
    })
    const september = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(september.filter((row) => row.month === 9)).toEqual([])
    const octoberWindow: TrailingMonthWindow = {
      ...septemberWindow(),
      startInclusive: new Date('2026-10-01T00:00:00.000Z'),
      endExclusive: new Date('2026-11-01T00:00:00.000Z'),
      startDateInclusive: '2026-10-01',
      endDateExclusive: '2026-11-01',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      salesThroughDateExclusive: '2026-11-01',
    }
    const october = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: octoberWindow,
    })
    expect(october.reduce((sum, row) => sum + row.netCents, 0)).toBe(6_000)
    expect(october.reduce((sum, row) => sum + row.units, 0)).toBe(1)
  })

  it('leaves revenue unchanged while the concession type list is empty', async () => {
    const fx = await seedDeliveryPractice('empty-concession')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[0],
      adjustedAt: SEP_15,
      cents: -500,
      adjustmentType: 'courtesy',
    })
    const rows = (
      await queryRevenueByLocationMonthly(AppDataSource, {
        orgIds: [fx.org.id],
        window: septemberWindow(),
      })
    ).rows
    expect(rows.reduce((sum, row) => sum + row.revenueCents, 0)).toBe(8_000)
  })

  it('nets line tax and counts a zero-dollar hearing aid as a unit', async () => {
    const fx = await seedDeliveryPractice('tax-zero')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 11_000, quantity: 1, taxCents: 1_000, deliveredAt: SEP_15 },
        { typeCode: 'HAID', cents: 0, quantity: 1, deliveredAt: SEP_15 },
      ],
    })
    const rows = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const september = rows.filter((row) => row.month === 9)
    expect(september.reduce((sum, row) => sum + row.netCents, 0)).toBe(10_000)
    expect(september.reduce((sum, row) => sum + row.units, 0)).toBe(2)
  })

  it('dates a completed visit with a null anchor by the scheduled day and drops an incomplete visit', async () => {
    const fx = await seedDeliveryPractice('visit')
    const completed = await seedVisit(fx, {
      scheduledAt: SEP_15,
      status: 'completed',
      anchor: null,
    })
    const incomplete = await seedVisit(fx, {
      scheduledAt: SEP_15,
      status: 'arrived',
      anchor: null,
    })
    await seedInvoice(fx, {
      issuedAt: AUG_15,
      visitId: completed.id,
      lines: [{ typeCode: 'FEE', cents: 2_500, description: 'Visit fee' }],
    })
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      visitId: incomplete.id,
      lines: [{ typeCode: 'FEE', cents: 9_999, description: 'Not complete' }],
    })
    const rows = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows.reduce((sum, row) => sum + row.netCents, 0)).toBe(2_500)
  })

  it('reverses a unit on the return date and an exchange on the exchange date, without return dollars', async () => {
    const fx = await seedDeliveryPractice('return')
    await seedInvoice(fx, {
      issuedAt: AUG_15,
      lines: [
        {
          typeCode: 'HAID',
          cents: 8_000,
          quantity: 1,
          deliveredAt: AUG_15,
          returnedAt: SEP_15,
        },
        {
          typeCode: 'HAID',
          cents: 3_000,
          quantity: 1,
          deliveredAt: AUG_15,
          exchangedAt: SEP_15,
        },
      ],
    })
    const rows = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: augustSeptemberWindow(),
    })
    const august = rows.filter((row) => row.month === 8)
    const september = rows.filter((row) => row.month === 9)
    expect(august.reduce((sum, row) => sum + row.units, 0)).toBe(2)
    expect(august.reduce((sum, row) => sum + row.netCents, 0)).toBe(11_000)
    expect(september.reduce((sum, row) => sum + row.units, 0)).toBe(-2)
    expect(september.reduce((sum, row) => sum + row.netCents, 0)).toBe(0)
  })

  it('splits a pair delivered in two months into a half share in the later month', async () => {
    const fx = await seedDeliveryPractice('pair')
    await seedInvoice(fx, {
      issuedAt: AUG_15,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: AUG_15 },
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_15 },
      ],
    })
    const septemberOnly = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(septemberOnly[0]?.shareSum).toBeCloseTo(0.5)
    expect(
      computeAverageTransactionPriceActual(
        septemberOnly[0]?.weightedCents ?? 0,
        septemberOnly[0]?.shareSum ?? 0,
      ),
    ).toBe(200)
  })

  it('nets a delivery and its return in the same window to zero units and a null ATP', async () => {
    const fx = await seedDeliveryPractice('same-window')
    await seedInvoice(fx, {
      issuedAt: SEP_01,
      lines: [
        {
          typeCode: 'HAID',
          cents: 4_000,
          quantity: 1,
          deliveredAt: SEP_01,
          returnedAt: SEP_20,
        },
      ],
    })
    const rows = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows.reduce((sum, row) => sum + row.units, 0)).toBe(0)
    const shares = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(shares).toEqual([])
    expect(computeAverageTransactionPriceActual(0, 0)).toBeNull()
  })

  it('gives a month that holds only returns a null ATP', async () => {
    const fx = await seedDeliveryPractice('returns-only')
    await seedInvoice(fx, {
      issuedAt: AUG_15,
      lines: [
        {
          typeCode: 'HAID',
          cents: 4_000,
          quantity: 1,
          deliveredAt: AUG_15,
          returnedAt: SEP_15,
        },
      ],
    })
    const shares = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const weighted = shares.reduce((sum, row) => sum + row.weightedCents, 0)
    const share = shares.reduce((sum, row) => sum + row.shareSum, 0)
    expect(share).toBeLessThan(0)
    expect(computeAverageTransactionPriceActual(weighted, share)).toBeNull()
  })

  it('excludes an invoice whose unit-eligible quantity is zero from ATP', async () => {
    const fx = await seedDeliveryPractice('zero-qty')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 5_000, quantity: 0, deliveredAt: SEP_15 }],
    })
    const shares = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(shares).toEqual([])
    expect(computeAverageTransactionPriceActual(0, 0)).toBeNull()
  })

  it('counts a mapped fitting fee on a completed visit and ignores an unmapped fee', async () => {
    const fx = await seedDeliveryPractice('fee')
    await seedFeeRole(fx, 'TPA fit', 'tpa_fitting_fee')
    const visit = await seedVisit(fx, {
      scheduledAt: SEP_15,
      status: 'completed',
      anchor: '2026-09-15',
    })
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      visitId: visit.id,
      lines: [{ typeCode: 'FEE', cents: 6_500, description: 'TPA fit' }],
    })
    const rows = await queryTpaEconomicsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows).toEqual([
      expect.objectContaining({
        locationId: fx.location.id,
        fitCents: 6_500,
        fitCount: 1,
        addlCents: 0,
      }),
    ])
  })

  it('returns nothing for another org or a location outside the scope', async () => {
    const fx = await seedDeliveryPractice('scope')
    const other = await seedDeliveryPractice('other-org')
    const annex = await seedLocation(fx, 'Annex')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 1_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedInvoice(other, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 50_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    const own = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(own.reduce((sum, row) => sum + row.netCents, 0)).toBe(1_000)
    const annexRows = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
      locationIds: [annex.id],
    })
    expect(annexRows).toEqual([])
  })

  it('counts a delivered device of every device type and drops the same type with no delivery stamp', async () => {
    const fx = await seedDeliveryPractice('device-types')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: DEVICE_TYPE_CODES.flatMap((typeCode) => [
        { typeCode, cents: 1_000, quantity: 1, deliveredAt: SEP_15 },
        { typeCode, cents: 2_000, quantity: 1 },
      ]),
    })
    const rows = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows.reduce((sum, row) => sum + row.netCents, 0)).toBe(1_000 * DEVICE_TYPE_CODES.length)
    expect(rows.reduce((sum, row) => sum + row.units, 0)).toBe(1)
  })
})
