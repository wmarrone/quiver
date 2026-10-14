import { Readable } from 'node:stream'
import { afterAll, expect, it } from 'vitest'
import { generateSlug } from '@quiver/types'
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
} from '../../../apps/api/src/services/vcp/vcpHearingTestEvents'
import { queryVcpPlannerNewPatientChannelActuals } from '../../../apps/api/src/services/vcp/vcpPlannerNewPatientChannelActuals'
import { queryActiveDatabaseLocationMonthSeries } from '../../../apps/api/src/services/vcp/vcpPlannerActiveDatabaseActuals'
import { queryCloseRateCounts } from '../../../apps/api/src/services/vcp/vcpPlannerCloseRateActuals'
import { queryVcpPlannerOpportunisticTestingActuals } from '../../../apps/api/src/services/vcp/vcpPlannerOpportunisticTestingActuals'
import {
  PLANNER_SNAPSHOT_COMPUTATION_VERSION,
  getActualsFromSnapshot,
} from '../../../apps/api/src/services/vcp/vcpPlannerMetricSnapshot'
import { queryRepurchaseRateCounts } from '../../../apps/api/src/services/vcp/vcpPlannerRepurchaseRateActuals'
import { queryVcpPlannerTnsActuals } from '../../../apps/api/src/services/vcp/vcpPlannerTnsActuals'
import { queryVisitTimeByLocation } from '../../../apps/api/src/services/vcp/vcpPlannerVisitTimeActuals'
import { trailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'
import { describeDb } from '../setup'

const AS_OF = new Date('2026-12-04T15:00:00.000Z')
const WINDOW = trailingMonthWindow('T3', AS_OF)
const orgIds: number[] = []

describeDb('VCP planner civil-date axis', () => {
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
    await AppDataSource.query(`DELETE FROM rpt_org_planner_metric_snapshot WHERE org_id IN (?)`, [
      ids,
    ])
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
    const close = await queryCloseRateCounts(AppDataSource, params)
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
})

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
  payerChannel: 'tpa' | null,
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
    appointmentTypeId: number
    providerId: number | null
    scheduledAt: Date
    timeZone: string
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
  visit.status = 'completed'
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
