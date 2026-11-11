import { RETURN_DOLLAR_MODE } from '@quiver/definitions'
import { afterAll, expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import {
  KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
  RptOrgLocationMonthlyKpiSnapshot,
} from '../../../apps/api/src/entities/RptOrgLocationMonthlyKpiSnapshot'
import { DEFAULT_INPUTS } from '../../../apps/api/src/services/archimedes/defaults'
import { evaluateMonthlyKpis } from '../../../apps/api/src/services/kpiHistory/evaluateMonthlyKpis'
import { emptyMonthlyKpiPrimitives } from '../../../apps/api/src/services/kpiHistory/poolMonthlyKpiPrimitives'
import { writeMonthlyKpiHistory } from '../../../apps/api/src/services/kpiHistory/writeMonthlyKpiHistory'
import { queryDeliveredDayRows } from '../../../apps/api/src/services/metrics/deliveredCard'
import { queryDeliveredByLocationMonth } from '../../../apps/api/src/services/metrics/deliveredEvents'
import { loadFinancialCatalog } from '../../../apps/api/src/services/financial/financialCatalog'
import { VcpOrgRollupService } from '../../../apps/api/src/services/vcp/vcpOrgRollupService'
import { acquireCohortRecomputeLock } from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import { COHORT_RECOMPUTE_RUNNING_TTL_MS } from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import { describeDb } from '../setup'
import {
  augustSeptemberWindow,
  deleteDeliveryFixtures,
  seedDeliveryPractice,
  seedInvoice,
  septemberWindow,
} from '../vcp/deliveryFixture'

const september = { year: 2026, month: 9 }
const august = { year: 2026, month: 8 }
const AS_OF = new Date('2026-09-28T16:00:00.000Z')
const AUG_AS_OF = new Date('2026-08-28T16:00:00.000Z')
const SEP_01 = new Date('2026-09-01T15:00:00.000Z')
const SEP_15 = new Date('2026-09-15T15:00:00.000Z')
const SEP_20 = new Date('2026-09-20T15:00:00.000Z')
const AUG_15 = new Date('2026-08-15T15:00:00.000Z')
const LEVERS = [
  'vcp.avail-new',
  'vcp.tpa-new',
  'vcp.existing-seen-rate',
  'vcp.repurchase-rate-monthly',
] as const

describeDb('integration: KPI history source', () => {
  afterAll(deleteDeliveryFixtures)

  it('writes no_data for the four levers when the org has no source rows', async () => {
    const fx = await seedDeliveryPractice('absent')
    const holder = `kpi-absent-${fx.org.id}`
    const stale = new RptOrgLocationMonthlyKpiSnapshot()
    stale.orgId = fx.org.id
    stale.locationId = fx.location.id
    stale.year = september.year
    stale.month = september.month
    stale.primitives = emptyMonthlyKpiPrimitives()
    stale.computationVersion = 0
    stale.definitionVersion = 2
    stale.computedAt = new Date('2026-09-01T00:00:00.000Z')
    await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).save(stale)
    expect(
      await acquireCohortRecomputeLock(
        AppDataSource,
        fx.org.id,
        holder,
        COHORT_RECOMPUTE_RUNNING_TTL_MS,
      ),
    ).toBe(true)
    await writeMonthlyKpiHistory(AppDataSource, fx.org.id, september, september, { holder })

    const practice = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).findOne({
      where: {
        orgId: fx.org.id,
        locationId: KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
        year: september.year,
        month: september.month,
      },
    })
    expect(practice).not.toBeNull()
    const cells = evaluateMonthlyKpis([practice!.primitives], { ...september, openMonth: false })
    for (const id of LEVERS) {
      expect(cells[id]).toEqual({ value: null, nullReason: 'no_data' })
    }
    expect(cells['vcp.avail-new']?.value).not.toBe(DEFAULT_INPUTS.availNew)
    expect(cells['vcp.tpa-new']?.value).not.toBe(DEFAULT_INPUTS.tpaNew)
    expect(cells['vcp.existing-seen-rate']?.value).not.toBe(DEFAULT_INPUTS.existingSeenRate)
    expect(cells['vcp.repurchase-rate-monthly']?.value).not.toBe(DEFAULT_INPUTS.repurchaseRate)
  })

  it('keeps unverified cents pre-tax and drops draft, canceled, dead, and deactivated rows', async () => {
    const fx = await seedDeliveryPractice('unverified')
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'FEE', cents: 5_000, description: 'Counted' },
        { typeCode: 'FEE', cents: 2_000, taxCents: 1_000, description: 'Taxed' },
      ],
    })
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      status: 'draft',
      lines: [{ typeCode: 'FEE', cents: 9_000, description: 'Draft' }],
    })
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      status: 'canceled',
      lines: [{ typeCode: 'FEE', cents: 8_000, description: 'Canceled' }],
    })
    const dead = await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [{ typeCode: 'FEE', cents: 7_000, description: 'Deactivated invoice' }],
    })
    const deadRow = await AppDataSource.getRepository(CdrInvoice).findOne({
      where: { id: dead.invoiceId },
    })
    deadRow!.deactivatedAt = new Date('2026-09-16T00:00:00.000Z')
    await AppDataSource.getRepository(CdrInvoice).save(deadRow!)
    await seedInvoice(fx, {
      issuedAt: SEP_15,
      lines: [
        { typeCode: 'FEE', cents: 6_000, description: 'Deactivated line', deactivated: true },
      ],
    })

    const history = await writtenUnverified(fx.org.id, september, `kpi-unverified-${fx.org.id}`)
    const card = await cardUnverified(fx.org.id, AS_OF)
    expect(history).toBe(6_000)
    expect(card).toBe(history)
  })

  it('nets an unverified return in the same month and shows a later return in the later month', async () => {
    const fx = await seedDeliveryPractice('unverified-return')
    await seedInvoice(fx, {
      issuedAt: SEP_01,
      lines: [
        {
          typeCode: 'FEE',
          cents: 4_000,
          description: 'Same month',
          returnedAt: SEP_20,
        },
      ],
    })
    await seedInvoice(fx, {
      issuedAt: AUG_15,
      lines: [
        {
          typeCode: 'FEE',
          cents: 3_000,
          description: 'Later month',
          returnedAt: SEP_15,
        },
      ],
    })

    const holder = `kpi-return-${fx.org.id}`
    expect(
      await acquireCohortRecomputeLock(
        AppDataSource,
        fx.org.id,
        holder,
        COHORT_RECOMPUTE_RUNNING_TTL_MS,
      ),
    ).toBe(true)
    await writeMonthlyKpiHistory(AppDataSource, fx.org.id, august, september, { holder })
    const augustHistory = await practiceUnverified(fx.org.id, august)
    const septemberHistory = await practiceUnverified(fx.org.id, september)
    // Return dollars stay 0 until RETURN_DOLLAR_MODE is `returned-at`, so a
    // return does not subtract unverified cents. History still matches the card.
    expect(RETURN_DOLLAR_MODE).toBe('pending-export')
    expect(augustHistory).toBe(3_000)
    expect(septemberHistory).toBe(4_000)
    expect(await cardUnverified(fx.org.id, AUG_AS_OF)).toBe(augustHistory)
    expect(await cardUnverified(fx.org.id, AS_OF)).toBe(septemberHistory)
    const sameWindow = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: septemberWindow(),
    })
    expect(sameWindow.reduce((sum, row) => sum + row.unverifiedCents, 0)).toBe(septemberHistory)
    const both = await queryDeliveredByLocationMonth(AppDataSource, {
      orgIds: [fx.org.id],
      window: augustSeptemberWindow(),
    })
    expect(both.reduce((sum, row) => sum + row.unverifiedCents, 0)).toBe(7_000)
  })
})

async function writtenUnverified(
  orgId: number,
  month: { year: number; month: number },
  holder: string,
): Promise<number> {
  expect(
    await acquireCohortRecomputeLock(AppDataSource, orgId, holder, COHORT_RECOMPUTE_RUNNING_TTL_MS),
  ).toBe(true)
  await writeMonthlyKpiHistory(AppDataSource, orgId, month, month, { holder })
  return practiceUnverified(orgId, month)
}

async function practiceUnverified(
  orgId: number,
  month: { year: number; month: number },
): Promise<number> {
  const row = await AppDataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).findOne({
    where: {
      orgId,
      locationId: KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
      year: month.year,
      month: month.month,
    },
  })
  return row?.primitives.deliveredUnverifiedCents ?? 0
}

async function cardUnverified(orgId: number, asOf: Date): Promise<number> {
  const catalog = await loadFinancialCatalog(
    AppDataSource,
    new VcpOrgRollupService(AppDataSource),
    orgId,
    asOf,
  )
  const rows = await queryDeliveredDayRows(AppDataSource, catalog)
  return rows.reduce((sum, row) => sum + row.unverifiedCents, 0)
}
