import { Readable } from 'node:stream'
import { afterAll, expect, it } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { generateSlug } from '@quiver/types'
import { getCommitSha, getEnvName } from '../../../apps/api/src/config/env'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrEhrUser } from '../../../apps/api/src/entities/CdrEhrUser'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrPatientMeasure } from '../../../apps/api/src/entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { LocationEhrLink } from '../../../apps/api/src/entities/LocationEhrLink'
import { Org } from '../../../apps/api/src/entities/Org'
import { RptOrgMonthlyCohortMaterialized } from '../../../apps/api/src/entities/RptOrgMonthlyCohortMaterialized'
import { RptOrgMonthlyCohortMember } from '../../../apps/api/src/entities/RptOrgMonthlyCohortMember'
import {
  PRACTICE_SLICE_LOCATION_ID,
  RptOrgPlannerMetricSnapshot,
} from '../../../apps/api/src/entities/RptOrgPlannerMetricSnapshot'
import { httpVisitAnchorDate } from '../../../apps/api/src/services/cdr/visitAnchorDate'
import {
  CdrHarvestService,
  type KindCounts,
} from '../../../apps/api/src/services/cdr/CdrHarvestService'
import { importAppointmentFeedFile } from '../../../apps/api/src/services/cdr/sunoFeed/importAppointmentFile'
import type { FeedCandidate } from '../../../apps/api/src/services/cdr/sunoFeed/feedCandidates'
import {
  patientIdsInRepurchaseCohortForEvents,
  queryHearingTestEventsForMonth,
  queryScheduledCompletedHearingTestEventsForMonth,
  queryScheduledHearingTestEventsForMonth,
} from '../../../apps/api/src/services/vcp/vcpHearingTestEvents'
import { queryVcpPlannerTestAppointmentOutcomeActuals } from '../../../apps/api/src/services/vcp/vcpPlannerTestAppointmentOutcomeActuals'
import {
  queryChannelPrimitivesByLocation,
  queryClosersByLocationMonthly,
  queryVcpPlannerNewPatientChannelActuals,
} from '../../../apps/api/src/services/vcp/vcpPlannerNewPatientChannelActuals'
import { queryActiveDatabaseLocationMonthSeries } from '../../../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals'
import { queryVcpPlannerOpportunisticTestingActuals } from '../../../apps/api/src/services/vcp/vcpPlannerOpportunisticTestingActuals'

async function closeCounts(
  params: Parameters<typeof queryVcpPlannerNewPatientChannelActuals>[1],
): Promise<{ newPatientCount: number; closedCount: number }> {
  const channel = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, params)
  return {
    newPatientCount:
      (channel.newPatientTpaCountActual ?? 0) + (channel.newPatientPrivateCountActual ?? 0),
    closedCount: channel.closedCountActual ?? 0,
  }
}
import { queryVcpPlannerPatientCohortFacts } from '../../../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts'
import { systemAuditIdentity } from '../../../apps/api/src/services/rpt/cohortRecomputeAudit'
import { patientCohortComputationVersion } from '../../../apps/api/src/services/rpt/patientCohortComputationVersion'
import { runGuardedCohortRecompute } from '../../../apps/api/src/services/rpt/runGuardedCohortRecompute'
import {
  PLANNER_SNAPSHOT_COMPUTATION_VERSION,
  getActualsFromSnapshot,
} from '../../../apps/api/src/services/vcp/vcpPlannerMetricSnapshot'
import { queryRepurchaseRateCounts } from '../../../apps/api/src/services/vcp/vcpPlannerRepurchaseRateActuals'
import { queryRevenueMonthlySeries } from '../../../apps/api/src/services/vcp/vcpPlannerRevenueActuals'
import { queryVcpPlannerAverageTransactionPriceActuals } from '../../../apps/api/src/services/vcp/vcpPlannerAverageTransactionPriceActuals'
import { FinancialMonthToDateService } from '../../../apps/api/src/services/financial/financialMonthToDateService'
import {
  queryTnsCountsByLocation,
  queryVcpPlannerTnsActuals,
} from '../../../apps/api/src/services/vcp/vcpPlannerTnsActuals'
import { queryVisitTimeByLocation } from '../../../apps/api/src/services/vcp/vcpPlannerVisitTimeActuals'
import { trailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'
import { describeDb } from '../setup'

const AS_OF = new Date('2026-12-04T15:00:00.000Z')
const WINDOW = trailingMonthWindow('T3', AS_OF)
const orgIds: number[] = []

describeDb('VCP planner calendar-date axis', () => {
  afterAll(async () => {
    if (!AppDataSource.isInitialized) return
    const named = await AppDataSource.query(`SELECT id FROM org WHERE name LIKE 'VCP civil %'`)
    const ids = [...new Set([...orgIds, ...named.map((row: { id: number }) => Number(row.id))])]
    if (ids.length === 0) return
    await AppDataSource.query(`DELETE FROM cdr_line_item WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_invoice WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_patient_measure WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_visit WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_patient WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_appointment_type WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_ehr_user WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_source_capture WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM cdr_ingestion_run WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM rpt_org_monthly_cohort_member WHERE org_id IN (?)`, [
      ids,
    ])
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id IN (?)`,
      [ids],
    )
    await AppDataSource.query(`DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?)`, [
      ids,
    ])
    await AppDataSource.query(`DELETE FROM rpt_org_planner_metric_snapshot WHERE org_id IN (?)`, [
      ids,
    ])
    await AppDataSource.query(
      `DELETE FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
      [ids],
    )
    await AppDataSource.query(`DELETE FROM rpt_location_monthly_hours WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM audit_log WHERE actor_org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM location_ehr_link WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM location WHERE org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [ids])
  })

  it('counts a same-day HAID sale and keeps the 90-day boundary', async () => {
    const fx = await seedPractice('civil-close')
    const chicago = await seedLocation(fx, 'Chicago', 'America/Chicago')
    const annex = await seedLocation(fx, 'Annex', 'America/Chicago')
    const testing = await seedAppointmentType(fx, 'testing', 'tpa')
    const followUp = await seedAppointmentType(fx, null, null)
    const provider = await seedProvider(fx)

    const sameDayAt = new Date('2026-09-01T14:30:00.000Z')
    const sameDay = await seedPatient(fx, 'Same')
    await seedHearingVisit(fx, {
      patientId: sameDay.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: provider.id,
      scheduledAt: sameDayAt,
      timeZone: 'America/Chicago',
    })
    await seedHaid(fx, sameDay.id, chicago.id, new Date('2026-09-01T00:00:00.000Z'))

    const day89 = await seedPatient(fx, 'Day89')
    await seedHearingVisit(fx, {
      patientId: day89.id,
      locationId: annex.id,
      appointmentTypeId: testing.id,
      providerId: provider.id,
      scheduledAt: sameDayAt,
      timeZone: 'America/Chicago',
    })
    await seedHaid(fx, day89.id, annex.id, new Date('2026-11-29T00:00:00.000Z'))

    const day90 = await seedPatient(fx, 'Day90')
    await seedHearingVisit(fx, {
      patientId: day90.id,
      locationId: annex.id,
      appointmentTypeId: testing.id,
      providerId: provider.id,
      scheduledAt: sameDayAt,
      timeZone: 'America/Chicago',
    })
    await seedHaid(fx, day90.id, annex.id, new Date('2026-11-30T00:00:00.000Z'))

    const opportunistic = await seedPatient(fx, 'Opp')
    const oppVisit = await seedHearingVisit(fx, {
      patientId: opportunistic.id,
      locationId: annex.id,
      appointmentTypeId: followUp.id,
      providerId: provider.id,
      scheduledAt: sameDayAt,
      timeZone: 'America/Chicago',
    })
    await seedAudg(fx, opportunistic.id, oppVisit.id)
    await seedHaid(fx, opportunistic.id, annex.id, new Date('2026-09-01T00:00:00.000Z'))

    const repurchase = await seedPatient(fx, 'Repurchase')
    await seedHearingVisit(fx, {
      patientId: repurchase.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: provider.id,
      scheduledAt: new Date('2020-06-15T15:00:00.000Z'),
      timeZone: 'America/Chicago',
    })
    await seedHaid(fx, repurchase.id, chicago.id, new Date('2020-01-15T00:00:00.000Z'))
    await seedHearingVisit(fx, {
      patientId: repurchase.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: provider.id,
      scheduledAt: sameDayAt,
      timeZone: 'America/Chicago',
    })
    await seedHaid(fx, repurchase.id, chicago.id, new Date('2026-09-01T00:00:00.000Z'))

    const params = { orgIds: [fx.org.id], window: WINDOW }
    await fillCohortMonths(fx)
    const close = await closeCounts(params)
    expect(close).toEqual({ newPatientCount: 4, closedCount: 3 })

    const channel = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, params)
    expect(channel.bookedTpaClosedCountActual).toBe(2)
    expect(channel.tpaCloseRateActual).toBe(66.67)

    const repurchaseCounts = await queryRepurchaseRateCounts(AppDataSource, params)
    expect(repurchaseCounts).toEqual({ repurchaseOppCount: 1, repurchasedCount: 1 })

    const opportunisticCounts = await queryVcpPlannerOpportunisticTestingActuals(
      AppDataSource,
      params,
    )
    expect(opportunisticCounts.opportunisticOppClosedCountActual).toBe(1)

    const visitTime = await queryVisitTimeByLocation(AppDataSource, params)
    const helped = visitTime.reduce((sum, row) => sum + row.newHelpedPatients, 0)
    expect(helped).toBe(3)

    const tnsChicago = await queryVcpPlannerTnsActuals(AppDataSource, {
      ...params,
      locationIds: [chicago.id],
    })
    expect(tnsChicago.patientTestedNotSoldCountActual).toBe(0)

    const september = await queryHearingTestEventsForMonth(AppDataSource, {
      orgIds: [fx.org.id],
      monthStart: new Date('2026-09-01T00:00:00.000Z'),
      monthEndExclusive: new Date('2026-10-01T00:00:00.000Z'),
    })
    const repurchaseEvent = september.find((event) => event.patientId === repurchase.id)
    expect(repurchaseEvent).toBeDefined()
    const priorPurchases = await patientIdsInRepurchaseCohortForEvents(
      AppDataSource,
      [fx.org.id],
      [repurchaseEvent!],
    )
    expect(priorPurchases.has(repurchase.id)).toBe(true)

    const sameDayEvent = september.find((event) => event.patientId === sameDay.id)
    expect(sameDayEvent).toBeDefined()
    const sameDayPrior = await patientIdsInRepurchaseCohortForEvents(
      AppDataSource,
      [fx.org.id],
      [sameDayEvent!],
    )
    expect(sameDayPrior.has(sameDay.id)).toBe(false)

    const active = await queryActiveDatabaseLocationMonthSeries(AppDataSource, params)
    const septemberChicago = active.find(
      (row) => row.year === 2026 && row.month === 8 && row.locationId === chicago.id,
    )
    expect(septemberChicago?.count).toBe(2)
  })

  it('puts tested-not-sold on the close-rate window, so no patient is both', async () => {
    await expectCloseOrTestedNotSold('civil-tns', '2026-09-01T14:30:00.000Z', [
      { name: 'Day0', saleOn: '2026-09-01', closed: true },
      { name: 'Day45', saleOn: '2026-10-16', closed: true },
      { name: 'Day89', saleOn: '2026-11-29', closed: true },
      { name: 'Day90', saleOn: '2026-11-30', closed: false },
      { name: 'NoSale', saleOn: null, closed: false },
    ])
  })

  it('counts a sale toward close rate and tested-not-sold only through the as-of date', async () => {
    // AS_OF is 2026-12-04 in Central time.
    await expectCloseOrTestedNotSold('civil-tns-asof', '2026-11-20T15:00:00.000Z', [
      { name: 'OnAsOf', saleOn: '2026-12-04', closed: true },
      { name: 'AfterAsOf', saleOn: '2026-12-10', closed: false },
    ])
  })

  async function expectCloseOrTestedNotSold(
    practiceName: string,
    testAt: string,
    cases: ReadonlyArray<{ name: string; saleOn: string | null; closed: boolean }>,
  ): Promise<void> {
    const fx = await seedPractice(practiceName)
    const testing = await seedAppointmentType(fx, 'testing', null)
    const locationByName = new Map<string, number>()
    for (const c of cases) {
      const location = await seedLocation(fx, `TNS ${c.name}`, 'America/Chicago')
      locationByName.set(c.name, location.id)
      const patient = await seedPatient(fx, c.name)
      await seedHearingVisit(fx, {
        patientId: patient.id,
        locationId: location.id,
        appointmentTypeId: testing.id,
        providerId: null,
        scheduledAt: new Date(testAt),
        timeZone: 'America/Chicago',
      })
      if (c.saleOn != null) {
        await seedHaid(fx, patient.id, location.id, new Date(`${c.saleOn}T00:00:00.000Z`))
      }
    }

    const closedCount = cases.filter((c) => c.closed).length
    const params = { orgIds: [fx.org.id], window: WINDOW }
    await fillCohortMonths(fx)
    expect(await closeCounts(params)).toEqual({
      newPatientCount: cases.length,
      closedCount,
    })
    expect(await queryVcpPlannerTnsActuals(AppDataSource, params)).toEqual({
      patientTestedNotSoldCountActual: cases.length - closedCount,
    })

    const closeByLocation = new Map(
      (await queryChannelPrimitivesByLocation(AppDataSource, params)).map((row) => [
        row.locationId,
        {
          closedCount: row.closedCount,
          newPatientCount: row.newPatientTpaCount + row.newPatientPrivateCount,
        },
      ]),
    )
    const tnsByLocation = new Map(
      (await queryTnsCountsByLocation(AppDataSource, params)).map((row) => [
        row.locationId,
        row.tnsCount,
      ]),
    )
    for (const c of cases) {
      const locationId = locationByName.get(c.name)!
      const closed = closeByLocation.get(locationId)?.closedCount ?? 0
      const tns = tnsByLocation.get(locationId) ?? 0
      expect({ name: c.name, closed, tns }).toEqual({
        name: c.name,
        closed: c.closed ? 1 : 0,
        tns: c.closed ? 0 : 1,
      })
    }
  }

  it('counts delivered lines for planner revenue and leaves undelivered aids in Invoiced', async () => {
    const fx = await seedPractice('civil-revenue')
    const chicago = await seedLocation(fx, 'Chicago', 'America/Chicago')
    const patient = await seedPatient(fx, 'Revenue')
    const invoice = (
      day: string,
      input: Omit<InvoiceInput, 'patientId' | 'locationId' | 'issuedAt'>,
    ) =>
      seedInvoice(fx, {
        ...input,
        patientId: patient.id,
        locationId: chicago.id,
        issuedAt: new Date(`2026-09-${day}T00:00:00.000Z`),
      })

    await invoice('15', {
      headerCents: 12_500,
      lines: [
        {
          typeCode: 'HAID',
          cents: 10_000,
          quantity: 1,
          deliveredAt: new Date('2026-09-15T00:00:00.000Z'),
        },
        { typeCode: 'SERV', cents: 2_500, deactivated: true },
      ],
    })
    await invoice('16', {
      headerCents: 4_000,
      lines: [
        {
          typeCode: 'HAID',
          cents: 4_000,
          quantity: 1,
          deliveredAt: new Date('2026-09-16T00:00:00.000Z'),
        },
      ],
    })
    await invoice('17', { headerCents: 3_000, lines: [] })
    await invoice('17', {
      headerCents: 2_000,
      lines: [
        { typeCode: 'HAID', cents: 2_000 },
        { typeCode: 'RTRN', cents: -2_000 },
      ],
    })
    await invoice('18', {
      headerCents: 5_000,
      status: 'draft',
      lines: [{ typeCode: 'HAID', cents: 5_000 }],
    })

    const params = { orgIds: [fx.org.id], window: WINDOW }
    const series = await queryRevenueMonthlySeries(AppDataSource, params)
    const september = series.find((point) => point.periodStart === '2026-09-01')
    expect(september?.revenueCents).toBe(12_000)

    const mtd = await new FinancialMonthToDateService(AppDataSource).getMonthToDate(
      fx.org.id,
      'practice',
      { asOf: new Date('2026-09-30T20:00:00.000Z') },
    )
    expect(mtd.totals.invoicedCents).toBe('14000')
    expect(mtd.totals.deliveredCents).toBe('12000')

    const atp = await queryVcpPlannerAverageTransactionPriceActuals(AppDataSource, params)
    expect(atp.averageTransactionPriceActual).toBe(70)
  })

  it('applies one sale and new-patient rule across close rate, cohort, tested-not-sold and Invoiced', async () => {
    const fx = await seedPractice('civil-golden')
    const chicago = await seedLocation(fx, 'Chicago', 'America/Chicago')
    const testing = await seedAppointmentType(fx, 'testing', null)
    const testAt = new Date('2026-09-01T14:30:00.000Z')
    const saleOn = new Date('2026-09-10T00:00:00.000Z')

    const tested = async (name: string, status?: string): Promise<CdrPatient> => {
      const patient = await seedPatient(fx, name)
      await seedHearingVisit(fx, {
        patientId: patient.id,
        locationId: chicago.id,
        appointmentTypeId: testing.id,
        providerId: null,
        scheduledAt: testAt,
        timeZone: 'America/Chicago',
        status,
      })
      return patient
    }
    const sale = (
      patient: CdrPatient,
      input: Omit<InvoiceInput, 'patientId' | 'locationId' | 'issuedAt' | 'headerCents'>,
    ) =>
      seedInvoice(fx, {
        ...input,
        patientId: patient.id,
        locationId: chicago.id,
        issuedAt: saleOn,
        headerCents: input.lines.reduce((sum, line) => sum + line.cents, 0),
      })

    const sold = await tested('Sold')
    await sale(sold, {
      lines: [{ typeCode: 'HAID', cents: 10_000, deliveredAt: saleOn }],
    })
    await sale(await tested('Draft'), {
      status: 'draft',
      lines: [{ typeCode: 'HAID', cents: 1_000 }],
    })
    await sale(await tested('Canceled'), {
      status: 'canceled',
      lines: [{ typeCode: 'HAID', cents: 1_000 }],
    })
    await sale(await tested('DeactivatedInvoice'), {
      deactivated: true,
      lines: [{ typeCode: 'HAID', cents: 1_000 }],
    })
    await sale(await tested('DeactivatedLine'), {
      lines: [{ typeCode: 'HAID', cents: 1_000, deactivated: true }],
    })
    await sale(await tested('Accessory'), {
      lines: [{ typeCode: 'ACC', cents: 3_000, deliveredAt: saleOn }],
    })

    const pair = await tested('SameInstantPair')
    await seedHearingVisit(fx, {
      patientId: pair.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: testAt,
      timeZone: 'America/Chicago',
    })

    const prior = await tested('PriorTest')
    await seedHearingVisit(fx, {
      patientId: prior.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: new Date('2026-01-12T15:00:00.000Z'),
      timeZone: 'America/Chicago',
    })
    await tested('NotKept', 'confirmed')

    const params = { orgIds: [fx.org.id], window: WINDOW }
    await fillCohortMonths(fx)
    const close = await closeCounts(params)
    expect(close).toEqual({ newPatientCount: 7, closedCount: 1 })

    const cohort = await queryVcpPlannerPatientCohortFacts(AppDataSource, params)
    expect(cohort.newPatientCount).toBe(close.newPatientCount)

    const tns = await queryVcpPlannerTnsActuals(AppDataSource, params)
    expect(tns.patientTestedNotSoldCountActual).toBe(close.newPatientCount - close.closedCount)

    const series = await queryRevenueMonthlySeries(AppDataSource, params)
    const september = series.find((point) => point.periodStart === '2026-09-01')
    expect(september?.revenueCents).toBe(13_000)
    const mtd = await new FinancialMonthToDateService(AppDataSource).getMonthToDate(
      fx.org.id,
      'practice',
      { asOf: new Date('2026-09-30T20:00:00.000Z') },
    )
    expect(mtd.totals.invoicedCents).toBe('13000')
  })

  it('applies one testing-appointment rule to show rate and appointment outcomes', async () => {
    const fx = await seedPractice('civil-testing-appt')
    const clinic = await seedLocation(fx, 'Clinic', 'America/Chicago')
    const testing = await seedAppointmentType(fx, 'testing', null)
    const followUp = await seedAppointmentType(fx, null, null)
    const seed = async (name: string, appointmentTypeId: number, day: string, status: string) => {
      const patient = await seedPatient(fx, name)
      await seedHearingVisit(fx, {
        patientId: patient.id,
        locationId: clinic.id,
        appointmentTypeId,
        providerId: null,
        scheduledAt: new Date(`2026-09-${day}T15:00:00.000Z`),
        timeZone: 'America/Chicago',
        status,
      })
      return patient.id
    }
    const kept = await seed('Kept', testing.id, '01', 'completed')
    const noShow = await seed('NoShow', testing.id, '02', 'no_show')
    await seed('FollowUp', followUp.id, '03', 'completed')

    const september = {
      orgIds: [fx.org.id],
      monthStart: new Date('2026-09-01T00:00:00.000Z'),
      monthEndExclusive: new Date('2026-10-01T00:00:00.000Z'),
    }
    const scheduled = await queryScheduledHearingTestEventsForMonth(AppDataSource, september)
    expect(scheduled.map((row) => row.patientId).sort()).toEqual([kept, noShow].sort())
    const completed = await queryScheduledCompletedHearingTestEventsForMonth(
      AppDataSource,
      september,
    )
    expect(completed.map((row) => row.patientId)).toEqual([kept])

    const outcomes = await queryVcpPlannerTestAppointmentOutcomeActuals(AppDataSource, {
      orgIds: [fx.org.id],
      window: WINDOW,
    })
    expect(outcomes).toEqual({
      testApptScheduledCountActual: 2,
      testApptKeptCountActual: 1,
      testApptNoShowCountActual: 1,
      testApptCanceledCountActual: 0,
    })
  })

  it('breaks a same-instant first-test tie by visit id, not appointment type', async () => {
    const fx = await seedPractice('civil-tiebreak')
    const tpaTesting = await seedAppointmentType(fx, 'testing', 'tpa')
    const testAt = new Date('2026-09-01T14:30:00.000Z')

    const seedTie = async (
      name: string,
      order: readonly ['tpa' | 'audg', 'tpa' | 'audg'],
    ): Promise<{ patientId: number; winner: number; loser: number }> => {
      const patient = await seedPatient(fx, name)
      const locationIds: number[] = []
      for (const [i, kind] of order.entries()) {
        const location = await seedLocation(fx, `Tie ${name} ${i}`, 'America/Chicago')
        locationIds.push(location.id)
        const visit = await seedHearingVisit(fx, {
          patientId: patient.id,
          locationId: location.id,
          appointmentTypeId: kind === 'tpa' ? tpaTesting.id : null,
          providerId: null,
          scheduledAt: testAt,
          timeZone: 'America/Chicago',
        })
        if (kind === 'audg') await seedAudg(fx, patient.id, visit.id)
      }
      return { patientId: patient.id, winner: locationIds[0]!, loser: locationIds[1]! }
    }
    const tpaFirst = await seedTie('TpaFirst', ['tpa', 'audg'])
    const audgFirst = await seedTie('AudgFirst', ['audg', 'tpa'])

    const params = { orgIds: [fx.org.id], window: WINDOW }
    const channel = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, params)
    expect(channel.newPatientTpaCountActual).toBe(1)
    expect(channel.newPatientPrivateCountActual).toBe(1)

    const tpaAtWinner = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      ...params,
      locationIds: [tpaFirst.winner],
    })
    expect(tpaAtWinner.newPatientTpaCountActual).toBe(1)
    expect(tpaAtWinner.newPatientPrivateCountActual).toBe(0)
    const privateAtWinner = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      ...params,
      locationIds: [audgFirst.winner],
    })
    expect(privateAtWinner.newPatientPrivateCountActual).toBe(1)
    expect(privateAtWinner.newPatientTpaCountActual).toBe(0)

    const closeByLocation = new Map(
      (await queryChannelPrimitivesByLocation(AppDataSource, params)).map((row) => [
        row.locationId,
        row.newPatientTpaCount + row.newPatientPrivateCount,
      ]),
    )
    const september = await queryHearingTestEventsForMonth(AppDataSource, {
      orgIds: [fx.org.id],
      monthStart: new Date('2026-09-01T00:00:00.000Z'),
      monthEndExclusive: new Date('2026-10-01T00:00:00.000Z'),
    })
    for (const tie of [tpaFirst, audgFirst]) {
      expect(closeByLocation.get(tie.winner)).toBe(1)
      expect(closeByLocation.get(tie.loser) ?? 0).toBe(0)
      expect(september.find((event) => event.patientId === tie.patientId)?.locationId).toBe(
        tie.winner,
      )
    }
  })

  it('does not count a patient as new at a later location', async () => {
    const fx = await seedPractice('civil-later-location')
    const testing = await seedAppointmentType(fx, 'testing', null)
    const first = await seedLocation(fx, 'First clinic', 'America/Chicago')
    const later = await seedLocation(fx, 'Later clinic', 'America/Chicago')
    const patient = await seedPatient(fx, 'Moved')
    await seedHearingVisit(fx, {
      patientId: patient.id,
      locationId: first.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: new Date('2026-09-01T15:00:00.000Z'),
      timeZone: 'America/Chicago',
    })
    await seedHearingVisit(fx, {
      patientId: patient.id,
      locationId: later.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: new Date('2026-09-15T15:00:00.000Z'),
      timeZone: 'America/Chicago',
    })

    const params = { orgIds: [fx.org.id], window: WINDOW }
    const atLater = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      ...params,
      locationIds: [later.id],
    })
    expect(atLater.newPatientPrivateCountActual).toBe(0)
    expect(atLater.newPatientTpaCountActual).toBe(0)
    const atFirst = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      ...params,
      locationIds: [first.id],
    })
    expect(atFirst.newPatientPrivateCountActual).toBe(1)
    expect(atFirst.newPatientTpaCountActual).toBe(0)
  })

  it('counts a close at the first-test location when the sale is at another location', async () => {
    const fx = await seedPractice('civil-close-elsewhere')
    const first = await seedLocation(fx, 'First clinic', 'America/Chicago')
    const saleClinic = await seedLocation(fx, 'Sale clinic', 'America/Chicago')
    const testing = await seedAppointmentType(fx, 'testing', null)
    const patient = await seedPatient(fx, 'Cross')
    await seedHearingVisit(fx, {
      patientId: patient.id,
      locationId: first.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: new Date('2026-09-01T15:00:00.000Z'),
      timeZone: 'America/Chicago',
    })
    await seedHaid(fx, patient.id, saleClinic.id, new Date('2026-09-10T00:00:00.000Z'))

    const params = { orgIds: [fx.org.id], window: WINDOW }
    const byLocation = await queryChannelPrimitivesByLocation(AppDataSource, params)
    expect(byLocation.find((row) => row.locationId === first.id)).toMatchObject({
      newPatientPrivateCount: 1,
      closedCount: 1,
    })
    expect(byLocation.find((row) => row.locationId === saleClinic.id)?.closedCount ?? 0).toBe(0)

    const closers = await queryClosersByLocationMonthly(AppDataSource, params)
    expect(closers).toEqual([
      {
        locationId: first.id,
        year: 2026,
        month: 9,
        privateClosedCount: 1,
        tpaClosedCount: 0,
      },
    ])

    const atSale = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      ...params,
      locationIds: [saleClinic.id],
    })
    expect(atSale.closedCountActual).toBe(0)
    expect(atSale.newPatientPrivateCountActual).toBe(0)
    const atFirst = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      ...params,
      locationIds: [first.id],
    })
    expect(atFirst.closedCountActual).toBe(1)
    expect(atFirst.newPatientPrivateCountActual).toBe(1)
  })

  it('buckets HTTP visits on the clinic day, including a two-zone midnight straddle', async () => {
    const fx = await seedPractice('civil-bucket')
    const chicago = await seedLocation(fx, 'Chicago', 'America/Chicago')
    const losAngeles = await seedLocation(fx, 'Los Angeles', 'America/Los_Angeles')
    const testing = await seedAppointmentType(fx, 'testing', null)

    const augustEvening = new Date('2026-08-31T23:30:00.000Z')
    const augustPatient = await seedPatient(fx, 'August')
    await seedHearingVisit(fx, {
      patientId: augustPatient.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: augustEvening,
      timeZone: 'America/Chicago',
    })

    const straddle = new Date('2026-09-01T05:30:00.000Z')
    const chicagoPatient = await seedPatient(fx, 'StraddleChicago')
    const laPatient = await seedPatient(fx, 'StraddleLa')
    await seedHearingVisit(fx, {
      patientId: chicagoPatient.id,
      locationId: chicago.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: straddle,
      timeZone: 'America/Chicago',
    })
    await seedHearingVisit(fx, {
      patientId: laPatient.id,
      locationId: losAngeles.id,
      appointmentTypeId: testing.id,
      providerId: null,
      scheduledAt: straddle,
      timeZone: 'America/Los_Angeles',
    })

    const august = await queryHearingTestEventsForMonth(AppDataSource, {
      orgIds: [fx.org.id],
      monthStart: new Date('2026-08-01T00:00:00.000Z'),
      monthEndExclusive: new Date('2026-09-01T00:00:00.000Z'),
    })
    const september = await queryHearingTestEventsForMonth(AppDataSource, {
      orgIds: [fx.org.id],
      monthStart: new Date('2026-09-01T00:00:00.000Z'),
      monthEndExclusive: new Date('2026-10-01T00:00:00.000Z'),
    })

    expect(august.map((event) => event.patientId).sort()).toEqual(
      [augustPatient.id, laPatient.id].sort(),
    )
    expect(september.map((event) => event.patientId)).toEqual([chicagoPatient.id])
    expect(august.find((event) => event.patientId === augustPatient.id)?.testDate).toBe(
      '2026-08-31',
    )
    expect(august.find((event) => event.patientId === laPatient.id)?.testDate).toBe('2026-08-31')
    expect(september[0]?.testDate).toBe('2026-09-01')
  })

  it('derives from the stamp owner through CSV import and HTTP harvest', async () => {
    const fx = await seedPractice('civil-derive')
    fx.org.ehrSystem = 1
    fx.org.ehrPracticeId = `civil-${fx.org.id}`
    await AppDataSource.getRepository(Org).save(fx.org)

    const chicago = await seedLocation(fx, 'Chicago', 'America/Chicago')
    await seedClinicLink(fx, chicago.id, '2358')
    await seedPatient(fx, 'Derive', '522376')

    const harvested = await harvestAppointment(fx, {
      id: 9001,
      start_moment: '2026-09-01T00:30:00.000Z',
      updated_at: '2026-09-02T12:00:00.000Z',
      patient: { id: 522376 },
      clinic: { id: 2358 },
    })
    expect(await readAnchorDateByEhrId(fx, '9001')).toBe('2026-08-31')
    expect(harvested).toBe('9001')

    await importAppointmentCsv(fx, '9001', '09/01/2026', '12:30 AM', '2026-09-01 00:00:00')
    expect(await readAnchorDateByEhrId(fx, '9001')).toBe('2026-08-31')

    await importAppointmentCsv(fx, '9002', '09/01/2026', '02:30 PM', '2026-09-03 12:00:00')
    await importAppointmentCsv(fx, '9003', '09/01/2026', '01:00 AM', '2026-09-03 12:00:00')
    expect(await readAnchorDateByEhrId(fx, '9002')).toBe('2026-09-01')
    expect(await readAnchorDateByEhrId(fx, '9003')).toBe('2026-09-01')

    await harvestAppointment(fx, {
      id: 9003,
      start_moment: '2026-09-01T00:30:00.000Z',
      updated_at: '2026-09-01T00:00:00.000Z',
      patient: { id: 522376 },
      clinic: { id: 2358 },
    })
    expect(await readAnchorDateByEhrId(fx, '9003')).toBe('2026-09-01')

    const unlocated = await seedPatient(fx, 'Nowhere', '522377')
    await harvestAppointment(fx, {
      id: 9004,
      start_moment: '2026-09-01T04:30:00.000Z',
      updated_at: '2026-09-02T12:00:00.000Z',
      patient: { id: Number(unlocated.ehrId) },
    })
    expect(await readAnchorDateByEhrId(fx, '9004')).toBe('2026-08-31')
  })

  it('misses a snapshot written at the previous computation version', async () => {
    const fx = await seedPractice('civil-snapshot')
    const row = new RptOrgPlannerMetricSnapshot()
    row.orgId = fx.org.id
    row.locationId = PRACTICE_SLICE_LOCATION_ID
    row.horizon = 'T3'
    row.primitives = {} as RptOrgPlannerMetricSnapshot['primitives']
    row.computationVersion = PLANNER_SNAPSHOT_COMPUTATION_VERSION - 1
    row.computedAt = new Date()
    await AppDataSource.getRepository(RptOrgPlannerMetricSnapshot).save(row)

    const snapshot = await getActualsFromSnapshot(AppDataSource, [fx.org.id], 'T3', [fx.org.slug], {
      asOf: new Date(),
    })
    expect(snapshot).toEqual({ ok: false, missReason: 'versionMismatch' })
  })

  it('counts the four new-patient fixtures and keeps a repurchase patient out of that count', async () => {
    const fx = await seedPractice('civil-membership')
    const clinic = await seedLocation(fx, 'Membership', 'America/Chicago')
    const tpa = await seedAppointmentType(fx, 'testing', 'tpa')
    const privatePay = await seedAppointmentType(fx, 'testing', 'private')
    const unmapped = await seedAppointmentType(fx, 'testing', null)
    const at = (day: string) => new Date(`${day}T15:00:00.000Z`)

    const seedFirstTest = async (
      name: string,
      day: string,
      appointmentTypeId: number | null,
      withAudiogram: boolean,
    ): Promise<void> => {
      const patient = await seedPatient(fx, name)
      const visit = await seedHearingVisit(fx, {
        patientId: patient.id,
        locationId: clinic.id,
        appointmentTypeId,
        providerId: null,
        scheduledAt: at(day),
        timeZone: 'America/Chicago',
      })
      if (withAudiogram) await seedAudg(fx, patient.id, visit.id)
    }

    await seedFirstTest('TpaMapped', '2026-09-02', tpa.id, false)
    await seedFirstTest('PrivateMapped', '2026-09-03', privatePay.id, false)
    await seedFirstTest('Unmapped', '2026-09-04', unmapped.id, false)
    await seedFirstTest('AudiogramOnly', '2026-09-05', null, true)

    const repurchase = await seedPatient(fx, 'Repurchase')
    const earlier = await seedHearingVisit(fx, {
      patientId: repurchase.id,
      locationId: clinic.id,
      appointmentTypeId: null,
      providerId: null,
      scheduledAt: at('2020-03-01'),
      timeZone: 'America/Chicago',
    })
    await seedAudg(fx, repurchase.id, earlier.id)
    const member = new RptOrgMonthlyCohortMember()
    member.orgId = fx.org.id
    member.locationId = clinic.id
    member.year = 2026
    member.month = 9
    member.cohortType = 'repurchase'
    member.patientId = repurchase.id
    member.testDate = '2026-09-10'
    member.computedAt = new Date('2026-09-10T15:00:00.000Z')
    member.definitionVersion = DEFINITION_VERSION
    await AppDataSource.getRepository(RptOrgMonthlyCohortMember).save(member)
    for (const month of [9, 10, 11]) {
      const watermark = new RptOrgMonthlyCohortMaterialized()
      watermark.orgId = fx.org.id
      watermark.year = 2026
      watermark.month = month
      watermark.computedAt = new Date('2026-12-04T15:00:00.000Z')
      watermark.definitionVersion = DEFINITION_VERSION
      await AppDataSource.getRepository(RptOrgMonthlyCohortMaterialized).save(watermark)
    }
    await seedHaid(fx, repurchase.id, clinic.id, at('2026-09-12'))

    const channel = await queryVcpPlannerNewPatientChannelActuals(AppDataSource, {
      orgIds: [fx.org.id],
      window: WINDOW,
    })
    expect(channel.newPatientTpaCountActual).toBe(1)
    expect(channel.newPatientPrivateCountActual).toBe(3)

    const repurchaseCounts = await queryRepurchaseRateCounts(AppDataSource, {
      orgIds: [fx.org.id],
      window: WINDOW,
    })
    expect(repurchaseCounts).toEqual({ repurchaseOppCount: 1, repurchasedCount: 1 })
  })
})

async function fillCohortMonths(fx: Fixture): Promise<void> {
  const previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(fx.org.id)
  try {
    const version = patientCohortComputationVersion()
    const result = await runGuardedCohortRecompute({
      dataSource: AppDataSource,
      orgId: fx.org.id,
      from: WINDOW.periodStart.slice(0, 7),
      to: WINDOW.periodEnd.slice(0, 7),
      runSlug: generateSlug(),
      identity: systemAuditIdentity(fx.org.id, 'planner-civil-date-test', null, null),
      oldVersion: version,
      newVersion: version,
      environment: getEnvName(),
      commitSha: getCommitSha(),
      writeIntent: true,
    })
    expect(result.outcome).toBe('completed')
  } finally {
    if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
  }
}

type Fixture = {
  org: Org
  captureId: string
  run: CdrIngestionRun
}

async function seedPractice(name: string): Promise<Fixture> {
  const org = new Org()
  org.name = `VCP civil ${name} ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(org)
  orgIds.push(saved.id)

  const run = new CdrIngestionRun()
  run.orgId = saved.id
  run.importMechanism = 2
  run.sourceRef = 'civil-date-test'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = saved.id
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'visit'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  return { org: saved, captureId: savedCap.id, run: savedRun }
}

async function seedLocation(fx: Fixture, name: string, timeZone: string): Promise<Location> {
  const location = new Location()
  location.orgId = fx.org.id
  location.name = name
  location.type = 'clinic'
  location.timeZone = timeZone
  location.internalCode = generateSlug()
  location.deactivatedAt = null
  return AppDataSource.getRepository(Location).save(location)
}

async function seedAppointmentType(
  fx: Fixture,
  quiverKey: 'testing' | null,
  payerChannel: 'tpa' | 'private' | null,
): Promise<CdrAppointmentType> {
  const apt = new CdrAppointmentType()
  apt.orgId = fx.org.id
  apt.sourceCaptureId = fx.captureId
  apt.name = quiverKey ?? 'follow-up'
  apt.quiverAppointmentTypeKey = quiverKey
  apt.payerChannel = payerChannel
  apt.deactivatedAt = null
  return AppDataSource.getRepository(CdrAppointmentType).save(apt)
}

async function seedProvider(fx: Fixture): Promise<CdrEhrUser> {
  const user = new CdrEhrUser()
  user.orgId = fx.org.id
  user.sourceCaptureId = fx.captureId
  user.fullName = 'Test Provider'
  user.isProvider = true
  user.deactivatedAt = null
  return AppDataSource.getRepository(CdrEhrUser).save(user)
}

async function seedPatient(fx: Fixture, givenName: string, ehrId?: string): Promise<CdrPatient> {
  const patient = new CdrPatient()
  patient.orgId = fx.org.id
  patient.sourceCaptureId = fx.captureId
  patient.givenName = givenName
  patient.familyName = 'Civil'
  patient.ehrSystem = ehrId == null ? null : 1
  patient.ehrId = ehrId ?? null
  patient.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

async function seedClinicLink(fx: Fixture, locationId: number, clinicEhrId: string): Promise<void> {
  const link = new LocationEhrLink()
  link.orgId = fx.org.id
  link.locationId = locationId
  link.ehrSystem = 1
  link.ehrId = clinicEhrId
  link.isCdrPrimary = true
  link.deactivatedAt = null
  await AppDataSource.getRepository(LocationEhrLink).save(link)
}

async function seedHearingVisit(
  fx: Fixture,
  input: {
    patientId: number
    locationId: number
    appointmentTypeId: number | null
    providerId: number | null
    scheduledAt: Date
    timeZone: string
    status?: string
  },
): Promise<CdrVisit> {
  const visit = new CdrVisit()
  visit.orgId = fx.org.id
  visit.patientId = input.patientId
  visit.locationId = input.locationId
  visit.appointmentTypeId = input.appointmentTypeId
  visit.providerEhrUserId = input.providerId
  visit.sourceCaptureId = fx.captureId
  visit.scheduledAt = input.scheduledAt
  visit.scheduledEndAt = new Date(input.scheduledAt.getTime() + 30 * 60 * 1000)
  visit.status = input.status ?? 'completed'
  visit.visitAnchorDate = httpVisitAnchorDate(input.scheduledAt, null, input.timeZone)
  visit.deactivatedAt = null
  return AppDataSource.getRepository(CdrVisit).save(visit)
}

async function seedHaid(
  fx: Fixture,
  patientId: number,
  locationId: number,
  issuedAt: Date,
): Promise<void> {
  const invoice = new CdrInvoice()
  invoice.orgId = fx.org.id
  invoice.patientId = patientId
  invoice.locationId = locationId
  invoice.sourceCaptureId = fx.captureId
  invoice.issuedAt = issuedAt
  invoice.deactivatedAt = null
  const saved = await AppDataSource.getRepository(CdrInvoice).save(invoice)

  const line = new CdrLineItem()
  line.orgId = fx.org.id
  line.invoiceId = saved.id
  line.sourceCaptureId = fx.captureId
  line.typeCode = 'HAID'
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)
}

type InvoiceInput = {
  patientId: number
  locationId: number
  issuedAt: Date
  headerCents: number
  status?: string
  deactivated?: boolean
  lines: ReadonlyArray<{
    typeCode: string
    cents: number
    deactivated?: boolean
    quantity?: number
    deliveredAt?: Date
  }>
}

async function seedInvoice(fx: Fixture, input: InvoiceInput): Promise<void> {
  const invoice = new CdrInvoice()
  invoice.orgId = fx.org.id
  invoice.patientId = input.patientId
  invoice.locationId = input.locationId
  invoice.sourceCaptureId = fx.captureId
  invoice.issuedAt = input.issuedAt
  invoice.status = input.status ?? null
  invoice.totalAmountCents = String(input.headerCents)
  invoice.deactivatedAt = input.deactivated === true ? new Date() : null
  const saved = await AppDataSource.getRepository(CdrInvoice).save(invoice)

  for (const item of input.lines) {
    const line = new CdrLineItem()
    line.orgId = fx.org.id
    line.invoiceId = saved.id
    line.sourceCaptureId = fx.captureId
    line.typeCode = item.typeCode
    line.totalAmountCents = String(item.cents)
    line.quantity = item.quantity == null ? null : String(item.quantity)
    line.deliveredAt = item.deliveredAt ?? null
    line.deactivatedAt = item.deactivated === true ? new Date() : null
    await AppDataSource.getRepository(CdrLineItem).save(line)
  }
}

async function seedAudg(fx: Fixture, patientId: number, visitId: string): Promise<void> {
  const measure = new CdrPatientMeasure()
  measure.orgId = fx.org.id
  measure.patientId = patientId
  measure.visitId = visitId
  measure.sourceCaptureId = fx.captureId
  measure.classCode = 'AUDG'
  measure.typeCode = 'AUDG'
  measure.data = {}
  measure.deactivatedAt = null
  await AppDataSource.getRepository(CdrPatientMeasure).save(measure)
}

async function importAppointmentCsv(
  fx: Fixture,
  appointmentId: string,
  date: string,
  startTime: string,
  updatedAt: string,
): Promise<void> {
  const practiceId = fx.org.ehrPracticeId ?? ''
  const csv = [
    'practice_id,appointment_id,patient_id,clinic_id,appointment_date,appointment_start_time,appointment_end_time,appointment_status,appointment_updated_at',
    `${practiceId},${appointmentId},522376,2358,${date},${startTime},03:00 PM,Completed,${updatedAt}`,
  ].join('\n')
  const fileId = Number(appointmentId)
  const result = await importAppointmentFeedFile({
    dataSource: AppDataSource,
    orgId: fx.org.id,
    ehrSystem: 1,
    runId: fx.run.id,
    deadlineMs: Date.now() + 30_000,
    onHeartbeat: async () => {},
    splitGet: {
      getObjectStreamByKey: async () => ({
        body: Readable.from([csv + '\n']),
        contentLength: csv.length,
      }),
    },
    candidate: {
      kind: 'appointment',
      nightKey: '2026-09-08',
      windowFrom: new Date('2026-09-08T00:00:00.000Z'),
      drop: { deliveryId: 'civil-date' },
      file: {
        id: fileId,
        slug: generateSlug(),
        splitS3Key: `civil/${appointmentId}.csv`,
        sunoPracticeId: practiceId,
        rowCount: 1,
        importCursorRow: null,
        appliedRowCount: 0,
        deferredRowCount: 0,
        rowErrorCount: 0,
        unattachedRowCount: 0,
        importedAt: null,
      },
    } as FeedCandidate,
  })
  if (result.applied !== 1 || result.rowErrors !== 0 || result.headerError != null) {
    throw new Error(`appointment import did not apply: ${JSON.stringify(result)}`)
  }
}

async function harvestAppointment(fx: Fixture, payload: Record<string, unknown>): Promise<string> {
  const service = new CdrHarvestService({
    dataSource: AppDataSource,
    encryptedFields: {} as never,
    platformSettings: {} as never,
  })
  const counts = Object.fromEntries(
    [
      'clinic',
      'ehr_user',
      'appointment_type',
      'tag',
      'managed_care_plan',
      'referral_source',
      'patient',
      'patient_policy',
      'visit',
      'device',
      'line_item',
      'noah_clinical',
    ].map((kind) => [
      kind,
      { seen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, written: 0 },
    ]),
  ) as KindCounts
  const result = await (
    service as unknown as {
      harvestVisitIncremental: (
        org: Org,
        run: CdrIngestionRun,
        client: {
          listAppointments: (query: {
            updatedSince: Date
          }) => AsyncGenerator<Record<string, unknown>>
        },
        counts: KindCounts,
        updatedSince: Date,
      ) => Promise<{ error?: unknown }>
    }
  ).harvestVisitIncremental(
    fx.org,
    fx.run,
    {
      async *listAppointments() {
        yield payload
      },
    },
    counts,
    new Date('2020-01-01T00:00:00.000Z'),
  )
  if (result.error != null) {
    throw result.error instanceof Error ? result.error : new Error(String(result.error))
  }
  return String(payload.id)
}

async function readAnchorDateByEhrId(fx: Fixture, ehrId: string): Promise<string> {
  const raw = await AppDataSource.query(
    `SELECT DATE_FORMAT(visit_anchor_date, '%Y-%m-%d') AS visitAnchorDate
     FROM cdr_visit WHERE org_id = ? AND ehr_id = ?`,
    [fx.org.id, ehrId],
  )
  return String(raw[0]?.visitAnchorDate ?? '')
}
