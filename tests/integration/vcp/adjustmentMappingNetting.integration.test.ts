import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAdjustmentTypeMapping } from '../../../apps/api/src/entities/CdrAdjustmentTypeMapping'
import { queryDeliveredByLocationMonth } from '../../../apps/api/src/services/metrics/deliveredEvents'
import { queryAtpSharesByLocation } from '../../../apps/api/src/services/metrics/deliveredEvents'
import { queryRevenueByLocationMonthly } from '../../../apps/api/src/services/metrics/revenueByLocationMonth'
import { queryTpaEconomicsByLocation } from '../../../apps/api/src/services/vcp/vcpPlannerTpaEconomicsActuals'
import { describeDb } from '../setup'
import {
  deleteDeliveryFixtures,
  seedAdjustment,
  seedDeliveryPractice,
  seedFeeRole,
  seedInvoice,
  seedLocation,
  seedVisit,
  septemberWindow,
  type DeliveryFixture,
} from './deliveryFixture'

const AUG_15 = new Date('2026-08-15T15:00:00.000Z')
const SEP_15 = new Date('2026-09-15T15:00:00.000Z')
const SEP_20 = new Date('2026-09-20T15:00:00.000Z')

async function mapType(fx: DeliveryFixture, adjustmentType: string, role: string): Promise<void> {
  const row = new CdrAdjustmentTypeMapping()
  row.orgId = fx.org.id
  row.adjustmentType = adjustmentType
  row.role = role
  await AppDataSource.getRepository(CdrAdjustmentTypeMapping).save(row)
}

describeDb('QVR-117 adjustment type netting', () => {
  afterAll(deleteDeliveryFixtures)

  it('AC-3 and AC-4: buckets sum to gross minus net, and unmapped types stay in Other', async () => {
    const fx = await seedDeliveryPractice('buckets')
    await mapType(fx, 'SAMPLE_ADJ_TYPE_A', 'price_concession')
    await mapType(fx, 'SAMPLE_ADJ_TYPE_B', 'write_off')
    await mapType(fx, 'SAMPLE_ADJ_TYPE_C', 'negotiated_rate')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -100,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -200,
      adjustmentType: 'SAMPLE_ADJ_TYPE_B',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -300,
      adjustmentType: 'SAMPLE_ADJ_TYPE_C',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -50,
      adjustmentType: 'SAMPLE_ADJ_TYPE_UNMAPPED',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -25,
      adjustmentType: null,
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -9_000,
      adjustmentType: 'SAMPLE_ADJ_TYPE_ZERO',
    })
    await AppDataSource.query(
      `UPDATE cdr_adjustment SET amount_cents = 0 WHERE org_id = ? AND adjustment_type = 'SAMPLE_ADJ_TYPE_ZERO'`,
      [fx.org.id],
    )

    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const september = revenue.rows.filter((row) => row.month === 9)
    const net = september.reduce((sum, row) => sum + row.revenueCents, 0)
    const buckets = september.reduce(
      (sum, row) => ({
        price_concession: sum.price_concession + row.buckets.price_concession,
        write_off: sum.write_off + row.buckets.write_off,
        negotiated_rate: sum.negotiated_rate + row.buckets.negotiated_rate,
        other: sum.other + row.buckets.other,
      }),
      { price_concession: 0, write_off: 0, negotiated_rate: 0, other: 0 },
    )
    const delivered = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const gross = delivered
      .filter((row) => row.month === 9)
      .reduce((sum, row) => sum + row.netCents, 0)

    expect(gross).toBe(10_000)
    expect(net).toBe(9_325)
    expect(buckets).toEqual({
      price_concession: 100,
      write_off: 200,
      negotiated_rate: 300,
      other: 75,
    })
    expect(
      buckets.price_concession + buckets.write_off + buckets.negotiated_rate + buckets.other,
    ).toBe(gross - net)
  })

  it('AC-3: a deactivated, draft, canceled, or lineless adjustment is not in a bucket', async () => {
    const fx = await seedDeliveryPractice('excluded')
    const kept = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    const draft = await seedInvoice(fx, {
      issuedAt: SEP_15,
      status: 'draft',
      lines: [{ typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    const canceled = await seedInvoice(fx, {
      issuedAt: SEP_15,
      status: 'canceled',
      lines: [{ typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    const empty = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15, deactivated: true },
      ],
    })
    for (const invoiceId of [draft.invoiceId, canceled.invoiceId, empty.invoiceId]) {
      await seedAdjustment(fx, {
        invoiceId,
        adjustedAt: SEP_20,
        cents: -500,
        adjustmentType: 'SAMPLE_ADJ_TYPE_A',
      })
    }
    await seedAdjustment(fx, {
      invoiceId: kept.invoiceId,
      adjustedAt: SEP_20,
      cents: -500,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
      deactivated: true,
    })
    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const september = revenue.rows.filter((row) => row.month === 9)
    expect(september.reduce((sum, row) => sum + row.revenueCents, 0)).toBe(8_000)
    expect(september.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(0)
  })

  it('AC-3: the bucket follows the invoice location, including a second clinic', async () => {
    const fx = await seedDeliveryPractice('location')
    const other = await seedLocation(fx, 'Other clinic')
    const home = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 4_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    const away = await seedInvoice(fx, {
      issuedAt: SEP_15,
      locationId: other.id,
      lines: [{ typeCode: 'HAID', cents: 6_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: home.invoiceId,
      adjustedAt: SEP_20,
      cents: -100,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    await seedAdjustment(fx, {
      invoiceId: away.invoiceId,
      adjustedAt: SEP_20,
      cents: -250,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const byLocation = new Map(revenue.rows.map((row) => [row.locationId, row]))
    expect(byLocation.get(fx.location.id)?.buckets.other).toBe(100)
    expect(byLocation.get(other.id)?.buckets.other).toBe(250)
  })

  it('AC-10: a full write-off drops ATP and the fee count, and Delivered stays gross', async () => {
    const fx = await seedDeliveryPractice('writeoff')
    await mapType(fx, 'SAMPLE_ADJ_TYPE_B', 'write_off')
    await seedFeeRole(fx, 'TPA fit', 'tpa_fitting_fee')
    const visit = await seedVisit(fx, {
      scheduledAt: SEP_15,
      status: 'completed',
      anchor: '2026-09-15',
    })
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      visitId: visit.id,
      lines: [
        { typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 },
        { typeCode: 'FEE', cents: 500, description: 'TPA fit', deliveredAt: SEP_15 },
      ],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[1],
      adjustedAt: SEP_20,
      cents: -8_500,
      adjustmentType: 'SAMPLE_ADJ_TYPE_B',
    })
    const delivered = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(delivered.reduce((sum, row) => sum + row.netCents, 0)).toBe(8_500)
    const shares = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(shares.reduce((sum, row) => sum + row.shareSum, 0)).toBe(0)
    expect(shares.reduce((sum, row) => sum + row.buckets.write_off, 0)).toBe(0)
    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(revenue.rows.reduce((sum, row) => sum + row.buckets.write_off, 0)).toBe(8_500)
    const fees = await queryTpaEconomicsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(fees.reduce((sum, row) => sum + row.fitCount, 0)).toBe(0)
  })

  it('AC-10: a positive adjustment raises net revenue', async () => {
    const fx = await seedDeliveryPractice('positive')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 1_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: 200,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const net = revenue.rows.reduce((sum, row) => sum + row.revenueCents, 0)
    expect(net).toBe(1_200)
    expect(revenue.rows.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(-200)
  })

  it('AC-3: ATP and fee buckets equal the signed cents those figures net', async () => {
    const fx = await seedDeliveryPractice('bucket-identity')
    await mapType(fx, 'SAMPLE_ADJ_TYPE_A', 'price_concession')
    await seedFeeRole(fx, 'TPA fit', 'tpa_fitting_fee')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_15 },
        { typeCode: 'FEE', cents: 500, description: 'TPA fit', deliveredAt: SEP_15 },
      ],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[0],
      adjustedAt: SEP_20,
      cents: -100,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[1],
      adjustedAt: SEP_20,
      cents: -40,
      adjustmentType: 'SAMPLE_ADJ_TYPE_UNMAPPED',
    })
    const shares = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const atpConcession = shares.reduce((sum, row) => sum + row.buckets.price_concession, 0)
    const atpOther = shares.reduce((sum, row) => sum + row.buckets.other, 0)
    expect(atpConcession).toBe(-100)
    expect(atpOther).toBe(-40)
    expect(shares.reduce((sum, row) => sum + row.weightedCents, 0)).toBe(
      10_500 + atpConcession + atpOther,
    )
    const fees = await queryTpaEconomicsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(fees.reduce((sum, row) => sum + row.fitBuckets.other, 0)).toBe(-40)
    expect(fees.reduce((sum, row) => sum + row.fitCents, 0)).toBe(460)
  })

  it('AC-3: an adjustment posted outside the window stays out of that month', async () => {
    const fx = await seedDeliveryPractice('outside-window')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 4_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: AUG_15,
      cents: -125,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    const september = revenue.rows.filter((row) => row.month === 9)
    expect(september.reduce((sum, row) => sum + row.revenueCents, 0)).toBe(4_000)
    expect(september.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(0)
  })

  it('AC-3: a no-line fee adjustment is bucketed, and a deactivated line still nets revenue', async () => {
    const fx = await seedDeliveryPractice('deactivated-line')
    await seedFeeRole(fx, 'TPA fit', 'tpa_fitting_fee')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'HAID', cents: 2_000, quantity: 1, deliveredAt: SEP_15, deactivated: true },
        { typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: SEP_15 },
        { typeCode: 'FEE', cents: 500, description: 'TPA fit', deliveredAt: SEP_15 },
      ],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: sale.lineIds[0],
      adjustedAt: SEP_20,
      cents: -100,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      lineItemId: null,
      adjustedAt: SEP_20,
      cents: -30,
      adjustmentType: 'SAMPLE_ADJ_TYPE_UNMAPPED',
    })
    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(revenue.rows.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(130)
    const shares = await queryAtpSharesByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(shares.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(-130)
    const fees = await queryTpaEconomicsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(fees.reduce((sum, row) => sum + row.fitCount, 0)).toBe(1)
    expect(fees.reduce((sum, row) => sum + row.fitBuckets.other, 0)).not.toBe(0)
  })

  it('AC-4: mapping a type moves its amount out of Other', async () => {
    const fx = await seedDeliveryPractice('map-moves')
    const sale = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'HAID', cents: 3_000, quantity: 1, deliveredAt: SEP_15 }],
    })
    await seedAdjustment(fx, {
      invoiceId: sale.invoiceId,
      adjustedAt: SEP_20,
      cents: -80,
      adjustmentType: 'SAMPLE_ADJ_TYPE_A',
    })
    const before = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(before.rows.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(80)
    expect(before.rows.reduce((sum, row) => sum + row.buckets.price_concession, 0)).toBe(0)
    await mapType(fx, 'SAMPLE_ADJ_TYPE_A', 'price_concession')
    const after = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(after.rows.reduce((sum, row) => sum + row.buckets.other, 0)).toBe(0)
    expect(after.rows.reduce((sum, row) => sum + row.buckets.price_concession, 0)).toBe(80)
  })
})
