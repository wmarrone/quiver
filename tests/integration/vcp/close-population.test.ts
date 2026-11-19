import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { repurchaseEventKeysForEvents } from '../../../apps/api/src/services/vcp/vcpHearingTestEvents'
import { queryVcpPlannerNewPatientChannelActuals } from '../../../apps/api/src/services/vcp/vcpPlannerNewPatientChannelActuals'
import { queryVcpPlannerTnsActuals } from '../../../apps/api/src/services/vcp/vcpPlannerTnsActuals'
import { describeDb } from '../setup'
import {
  deleteDeliveryFixtures,
  seedCohortMember,
  seedDeliveryPractice,
  seedHearingTest,
  seedInvoice,
  seedPatient,
  septemberWindow,
} from './deliveryFixture'

const SEP_01 = new Date('2026-09-01T15:00:00.000Z')
const SEP_02 = new Date('2026-09-02T15:00:00.000Z')
const SEP_05 = new Date('2026-09-05T15:00:00.000Z')
const OLD_PURCHASE = new Date('2019-01-15T15:00:00.000Z')
const RECENT_PURCHASE = new Date('2024-01-15T15:00:00.000Z')
const RETURNED_BEFORE = new Date('2026-08-01T15:00:00.000Z')

describeDb('close population and repurchase lookback', () => {
  afterAll(deleteDeliveryFixtures)

  it('treats a purchase at least four years earlier as a repurchase, and a newer or returned one as not', async () => {
    const fx = await seedDeliveryPractice('lookback')
    const oldBuyer = await seedPatient(fx, 'Old')
    const recentBuyer = await seedPatient(fx, 'Recent')
    const returnedBuyer = await seedPatient(fx, 'Returned')
    await seedInvoice(fx, {
      issuedAt: OLD_PURCHASE,
      patientId: oldBuyer.id,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: OLD_PURCHASE }],
    })
    await seedInvoice(fx, {
      issuedAt: RECENT_PURCHASE,
      patientId: recentBuyer.id,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: RECENT_PURCHASE }],
    })
    await seedInvoice(fx, {
      issuedAt: OLD_PURCHASE,
      patientId: returnedBuyer.id,
      lines: [
        {
          typeCode: 'HAID',
          cents: 10_000,
          quantity: 1,
          deliveredAt: OLD_PURCHASE,
          returnedAt: RETURNED_BEFORE,
        },
      ],
    })
    const keys = await repurchaseEventKeysForEvents(
      AppDataSource,
      [fx.org.id],
      [
        { patientId: oldBuyer.id, testDate: '2026-09-01' },
        { patientId: recentBuyer.id, testDate: '2026-09-01' },
        { patientId: returnedBuyer.id, testDate: '2026-09-01' },
      ],
    )
    expect(keys.has(`${oldBuyer.id}|2026-09-01`)).toBe(true)
    expect(keys.has(`${recentBuyer.id}|2026-09-01`)).toBe(false)
    expect(keys.has(`${returnedBuyer.id}|2026-09-01`)).toBe(false)
  })

  it('makes closes plus tested-not-sold equal the new patients', async () => {
    const fx = await seedDeliveryPractice('identity')
    const sold = await seedPatient(fx, 'Sold')
    const open = await seedPatient(fx, 'Open')
    await seedHearingTest(fx, { scheduledAt: SEP_01, anchor: '2026-09-01', patientId: sold.id })
    await seedHearingTest(fx, { scheduledAt: SEP_02, anchor: '2026-09-02', patientId: open.id })
    await seedInvoice(fx, {
      issuedAt: SEP_05,
      patientId: sold.id,
      lines: [{ typeCode: 'HAID', cents: 10_000, quantity: 1, deliveredAt: SEP_05 }],
    })
    await seedCohortMember(fx, { patientId: sold.id, testDate: '2026-09-01' })
    await seedCohortMember(fx, { patientId: open.id, testDate: '2026-09-02' })
    const window = septemberWindow()
    const channel = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      orgIds: [fx.org.id],
      window,
    })
    const newPatientCount =
      (channel.newPatientTpaCountActual ?? 0) + (channel.newPatientPrivateCountActual ?? 0)
    const closedCount = channel.closedCountActual ?? 0
    const tns = await queryVcpPlannerTnsActuals(AppDataSource, { orgIds: [fx.org.id], window })
    expect(closedCount + (tns.patientTestedNotSoldCountActual ?? 0)).toBe(newPatientCount)
    expect(newPatientCount).toBe(2)
    expect(closedCount).toBe(1)
  })
})
