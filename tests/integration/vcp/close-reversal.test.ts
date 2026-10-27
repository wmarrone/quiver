import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import {
  queryCloseReversalsByLocation,
  queryCloseReversalsByLocationMonthly,
} from '../../../apps/api/src/services/metrics/closeReversal'
import { describeDb } from '../setup'
import {
  deleteDeliveryFixtures,
  seedDeliveryPractice,
  seedHearingTest,
  seedInvoice,
  seedPatient,
  septemberWindow,
} from './deliveryFixture'

const AUG_01 = new Date('2026-08-01T15:00:00.000Z')
const AUG_05 = new Date('2026-08-05T15:00:00.000Z')
const AUG_20 = new Date('2026-08-20T15:00:00.000Z')
const JUN_01 = new Date('2026-06-01T15:00:00.000Z')
const JUN_05 = new Date('2026-06-05T15:00:00.000Z')
const SEP_10 = new Date('2026-09-10T15:00:00.000Z')
const SEP_12 = new Date('2026-09-12T15:00:00.000Z')
const SEP_15 = new Date('2026-09-15T15:00:00.000Z')
const SEP_20 = new Date('2026-09-20T15:00:00.000Z')

describeDb('close reversal on MySQL', () => {
  afterAll(deleteDeliveryFixtures)

  it('reverses a September return of a close from an earlier test month', async () => {
    const fx = await seedDeliveryPractice('full-return')
    await seedHearingTest(fx, { scheduledAt: AUG_01, anchor: '2026-08-01' })
    await seedInvoice(fx, {
      issuedAt: AUG_05,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: AUG_05, returnedAt: SEP_15 },
      ],
    })
    const rows = await queryCloseReversalsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows).toEqual([
      expect.objectContaining({
        locationId: fx.location.id,
        closeReversalNewCount: 1,
      }),
    ])
    const monthly = await queryCloseReversalsByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(monthly).toEqual([
      expect.objectContaining({
        locationId: fx.location.id,
        returnYear: 2026,
        returnMonth: 9,
        bookedChannel: 'private',
        count: 1,
      }),
    ])
  })

  it('does not reverse a partial return', async () => {
    const fx = await seedDeliveryPractice('partial')
    await seedHearingTest(fx, { scheduledAt: AUG_01, anchor: '2026-08-01' })
    await seedInvoice(fx, {
      issuedAt: AUG_05,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: AUG_05, returnedAt: SEP_15 },
        { typeCode: 'HAID', cents: 8_000, quantity: 1, deliveredAt: AUG_05 },
      ],
    })
    const rows = await queryCloseReversalsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows).toEqual([])
  })

  it('keeps an exchange whose replacement is inside the sale window, and reverses one after day 89', async () => {
    const inside = await seedDeliveryPractice('exchange-inside')
    await seedHearingTest(inside, { scheduledAt: AUG_01, anchor: '2026-08-01' })
    await seedInvoice(inside, {
      issuedAt: AUG_05,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: AUG_05, exchangedAt: SEP_10 },
      ],
    })
    await seedInvoice(inside, {
      issuedAt: SEP_12,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_12 }],
    })
    const kept = await queryCloseReversalsByLocation(AppDataSource, {
      orgIds: [inside.org.id],
      window: septemberWindow(),
    })
    expect(kept).toEqual([])

    const outside = await seedDeliveryPractice('exchange-outside')
    await seedHearingTest(outside, { scheduledAt: JUN_01, anchor: '2026-06-01' })
    await seedInvoice(outside, {
      issuedAt: JUN_05,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: JUN_05, exchangedAt: SEP_15 },
      ],
    })
    await seedInvoice(outside, {
      issuedAt: SEP_20,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_20 }],
    })
    const reversed = await queryCloseReversalsByLocation(AppDataSource, {
      orgIds: [outside.org.id],
      window: septemberWindow(),
    })
    expect(reversed).toEqual([
      expect.objectContaining({ locationId: outside.location.id, closeReversalNewCount: 1 }),
    ])
  })

  it('counts one reversal when the patient has two tests and only the first was the close', async () => {
    const fx = await seedDeliveryPractice('two-tests')
    await seedHearingTest(fx, { scheduledAt: AUG_01, anchor: '2026-08-01' })
    await seedHearingTest(fx, { scheduledAt: AUG_20, anchor: '2026-08-20' })
    await seedInvoice(fx, {
      issuedAt: AUG_05,
      lines: [
        { typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: AUG_05, returnedAt: SEP_15 },
      ],
    })
    const rows = await queryCloseReversalsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows).toEqual([
      expect.objectContaining({ locationId: fx.location.id, closeReversalNewCount: 1 }),
    ])
    const monthly = await queryCloseReversalsByLocationMonthly(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(monthly.reduce((sum, row) => sum + row.count, 0)).toBe(1)
  })

  it('does not treat a later test as the close when the patient already closed on the first', async () => {
    const fx = await seedDeliveryPractice('later-test')
    const first = await seedPatient(fx, 'First')
    await seedHearingTest(fx, { scheduledAt: AUG_01, anchor: '2026-08-01', patientId: first.id })
    await seedHearingTest(fx, { scheduledAt: AUG_20, anchor: '2026-08-20', patientId: first.id })
    await seedInvoice(fx, {
      issuedAt: AUG_05,
      patientId: first.id,
      lines: [
        { typeCode: 'HAID', cents: 4_000, quantity: 1, deliveredAt: AUG_05, returnedAt: SEP_15 },
      ],
    })
    const rows = await queryCloseReversalsByLocation(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]?.closeReversalNewCount).toBe(1)
  })
})
