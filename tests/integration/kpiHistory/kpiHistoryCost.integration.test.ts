import { DEFINITION_VERSION } from '@quiver/definitions'
import { afterAll, expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAdjustment } from '../../../apps/api/src/entities/CdrAdjustment'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrPayment } from '../../../apps/api/src/entities/CdrPayment'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { KPI_HISTORY_COMPUTATION_VERSION } from '../../../apps/api/src/services/kpiHistory/kpiHistoryVersions'
import { oldestStaleKpiMonth } from '../../../apps/api/src/services/kpiHistory/oldestStaleKpiMonth'
import { writeMonthlyKpiHistory } from '../../../apps/api/src/services/kpiHistory/writeMonthlyKpiHistory'
import {
  acquireCohortRecomputeLock,
  releaseCohortRecomputeLock,
} from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import { queryEarliestActivityByLocation } from '../../../apps/api/src/services/metrics/earliestActivityMonth'
import { seedOrg } from '../seed'
import { describeDb } from '../setup'

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const LOCATIONS = 249
const MONTHS = 84

describeDb('integration: KPI history cost fixture', () => {
  const orgIds: number[] = []

  afterAll(async () => {
    if (!AppDataSource.isInitialized || orgIds.length === 0) return
    for (const table of [
      'cdr_payment',
      'cdr_adjustment',
      'cdr_line_item',
      'cdr_invoice',
      'cdr_visit',
      'cdr_patient',
      'cdr_source_capture',
      'cdr_ingestion_run',
    ]) {
      await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
    }
    await AppDataSource.query(
      `DELETE h FROM rpt_location_monthly_hours h
       INNER JOIN location l ON l.id = h.location_id
       WHERE l.org_id IN (?)`,
      [orgIds],
    )
    for (const table of [
      'rpt_org_location_monthly_kpi_snapshot',
      'rpt_org_monthly_cohort_member',
      'rpt_org_monthly_cohort_materialized',
      'rpt_org_cohort_recompute_lock',
      'rpt_org_planner_metric_snapshot',
      'location',
      'org_feature_grant',
    ]) {
      await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
    }
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
  })

  it('times the stale read, the earliest-activity union, and an 84-month recompute', async () => {
    const scan = await seedOrg(AppDataSource, {
      name: `KPI cost scan ${generateSlug()}`,
      type: PRACTICE,
    })
    const recompute = await seedOrg(AppDataSource, {
      name: `KPI cost recompute ${generateSlug()}`,
      type: PRACTICE,
    })
    orgIds.push(scan.id, recompute.id)
    const location = new Location()
    location.orgId = recompute.id
    location.name = 'Cost clinic'
    location.type = 'clinic'
    location.timeZone = 'America/Chicago'
    location.internalCode = generateSlug()
    location.operatingUnitId = null
    location.deactivatedAt = null
    const savedLocation = await AppDataSource.getRepository(Location).save(location)
    const months = monthWindow()
    const oldest = months[0]!
    await AppDataSource.query(
      `INSERT INTO rpt_location_monthly_hours
         (org_id, location_id, year, month, hours, source, updated_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 'manual', NULL, NOW(3), NOW(3))`,
      [recompute.id, savedLocation.id, oldest.year, oldest.month],
    )
    await seedClinicalMonths(recompute.id, savedLocation.id, months)
    const clinical = await clinicalCounts(recompute.id)
    expect(clinical).toEqual({
      visits: MONTHS,
      invoices: MONTHS,
      lines: MONTHS,
      payments: MONTHS,
      adjustments: MONTHS,
    })

    const stale = months[0]!
    const values: unknown[] = []
    const placeholders: string[] = []
    for (let locationId = 1; locationId <= LOCATIONS; locationId += 1) {
      for (const point of months) {
        const version =
          point.year === stale.year && point.month === stale.month
            ? 0
            : KPI_HISTORY_COMPUTATION_VERSION
        placeholders.push('(?, ?, ?, ?, CAST(? AS JSON), ?, ?, NOW(3))')
        values.push(scan.id, locationId, point.year, point.month, '{}', version, DEFINITION_VERSION)
      }
    }
    for (let offset = 0; offset < placeholders.length; offset += 1000) {
      const slice = placeholders.slice(offset, offset + 1000)
      const params = values.slice(offset * 7, (offset + 1000) * 7)
      await AppDataSource.query(
        `INSERT INTO rpt_org_location_monthly_kpi_snapshot
           (org_id, location_id, year, month, primitives, computation_version, definition_version, computed_at)
         VALUES ${slice.join(', ')}`,
        params,
      )
    }
    const counted = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id = ?`,
      [scan.id],
    )) as Array<{ n: number | string }>
    expect(Number(counted[0]?.n)).toBe(LOCATIONS * MONTHS)

    const explain = (await AppDataSource.query(
      `EXPLAIN SELECT year, month
         FROM rpt_org_location_monthly_kpi_snapshot
        WHERE org_id = ?
          AND (computation_version <> ? OR definition_version <> ?)
        ORDER BY year ASC, month ASC
        LIMIT 1`,
      [scan.id, KPI_HISTORY_COMPUTATION_VERSION, DEFINITION_VERSION],
    )) as Array<{ key: string | null; rows: number | string; Extra: string | null }>
    expect(explain[0]?.key).toBe('UQ_rpt_kpi_snapshot_org_location_month')
    const analyzed = (await AppDataSource.query(
      `EXPLAIN ANALYZE SELECT year, month
         FROM rpt_org_location_monthly_kpi_snapshot
        WHERE org_id = ?
          AND (computation_version <> ? OR definition_version <> ?)
        ORDER BY year ASC, month ASC
        LIMIT 1`,
      [scan.id, KPI_HISTORY_COMPUTATION_VERSION, DEFINITION_VERSION],
    )) as Array<Record<string, string>>
    const plan = Object.values(analyzed[0] ?? {}).join(' ')
    expect(plan).toContain('UQ_rpt_kpi_snapshot_org_location_month')
    const staleStarted = Date.now()
    const found = await oldestStaleKpiMonth(AppDataSource, scan.id)
    const staleMs = Date.now() - staleStarted
    expect(found).toEqual(stale)

    const earliestExplain = (await AppDataSource.query(
      `EXPLAIN SELECT location_id, year, month FROM rpt_location_monthly_hours WHERE org_id = ?`,
      [recompute.id],
    )) as Array<{ key: string | null }>
    const visitExplain = (await AppDataSource.query(
      `EXPLAIN SELECT location_id, visit_anchor_date
         FROM cdr_visit
        WHERE org_id = ? AND deactivated_at IS NULL AND visit_anchor_date IS NOT NULL`,
      [recompute.id],
    )) as Array<{ key: string | null; rows: number | string }>
    expect(visitExplain[0]?.key).toEqual(expect.any(String))
    const earliestStarted = Date.now()
    const activity = await queryEarliestActivityByLocation(AppDataSource, recompute.id)
    const earliestMs = Date.now() - earliestStarted
    expect(activity.get(savedLocation.id)).toEqual(oldest)

    const holder = generateSlug()
    expect(
      await acquireCohortRecomputeLock(AppDataSource, recompute.id, holder, 15 * 60 * 1000),
    ).toBe(true)
    const recomputeStarted = Date.now()
    let written = 0
    let recomputeStatements = 0
    try {
      recomputeStatements = await countStatements(async () => {
        written = await writeMonthlyKpiHistory(
          AppDataSource,
          recompute.id,
          months[0]!,
          months[months.length - 1]!,
          { holder },
        )
      })
    } finally {
      await releaseCohortRecomputeLock(AppDataSource, recompute.id, holder)
    }
    const recomputeMs = Date.now() - recomputeStarted
    expect(written).toBeGreaterThan(0)
    expect(recomputeStatements).toBeGreaterThan(MONTHS)
    console.info(
      JSON.stringify({
        fixture: 'tests/integration/kpiHistory/kpiHistoryCost.integration.test.ts',
        snapshotRows: LOCATIONS * MONTHS,
        explainRows: Number(explain[0]?.rows),
        explainExtra: explain[0]?.Extra,
        staleMs,
        earliestKey: earliestExplain[0]?.key,
        visitKey: visitExplain[0]?.key,
        visitRows: Number(visitExplain[0]?.rows),
        clinical,
        earliestMs,
        recomputeMonths: MONTHS,
        recomputeStatements,
        recomputeMs,
        written,
      }),
    )
  }, 600_000)
})

async function seedClinicalMonths(
  orgId: number,
  locationId: number,
  months: ReadonlyArray<{ year: number; month: number }>,
): Promise<void> {
  const started = new Date('2019-11-01T00:00:00.000Z')
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.importMechanism = 2
  run.sourceRef = 'kpi-cost-fixture'
  run.startedAt = started
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = started
  cap.lastSeenAt = started
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCap.id
  patient.givenName = 'Ada'
  patient.familyName = 'Cost'
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
  for (const point of months) {
    const day = `${point.year}-${String(point.month).padStart(2, '0')}-15`
    const at = new Date(`${day}T15:00:00.000Z`)
    const visit = new CdrVisit()
    visit.orgId = orgId
    visit.patientId = savedPatient.id
    visit.locationId = locationId
    visit.sourceCaptureId = savedCap.id
    visit.scheduledAt = at
    visit.scheduledEndAt = new Date(at.getTime() + 30 * 60 * 1000)
    visit.status = 'completed'
    visit.visitAnchorDate = day
    visit.deactivatedAt = null
    await AppDataSource.getRepository(CdrVisit).save(visit)
    const invoice = new CdrInvoice()
    invoice.orgId = orgId
    invoice.patientId = savedPatient.id
    invoice.locationId = locationId
    invoice.sourceCaptureId = savedCap.id
    invoice.issuedAt = at
    invoice.totalAmountCents = '100'
    invoice.deactivatedAt = null
    const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)
    const line = new CdrLineItem()
    line.orgId = orgId
    line.invoiceId = savedInvoice.id
    line.sourceCaptureId = savedCap.id
    line.typeCode = 'HAID'
    line.totalAmountCents = '100'
    line.deliveredAt = at
    line.deactivatedAt = null
    const savedLine = await AppDataSource.getRepository(CdrLineItem).save(line)
    const payment = new CdrPayment()
    payment.orgId = orgId
    payment.patientId = savedPatient.id
    payment.invoiceId = savedInvoice.id
    payment.lineItemId = savedLine.id
    payment.locationId = locationId
    payment.sourceCaptureId = savedCap.id
    payment.paidAt = at
    payment.amountCents = '100'
    payment.deactivatedAt = null
    await AppDataSource.getRepository(CdrPayment).save(payment)
    const adjustment = new CdrAdjustment()
    adjustment.orgId = orgId
    adjustment.patientId = savedPatient.id
    adjustment.invoiceId = savedInvoice.id
    adjustment.lineItemId = savedLine.id
    adjustment.locationId = locationId
    adjustment.sourceCaptureId = savedCap.id
    adjustment.adjustedAt = at
    adjustment.amountCents = '10'
    adjustment.adjustmentType = 'write_off'
    adjustment.deactivatedAt = null
    await AppDataSource.getRepository(CdrAdjustment).save(adjustment)
  }
}

async function clinicalCounts(orgId: number): Promise<{
  visits: number
  invoices: number
  lines: number
  payments: number
  adjustments: number
}> {
  const count = async (table: string): Promise<number> => {
    const rows = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM \`${table}\` WHERE org_id = ?`,
      [orgId],
    )) as Array<{ n: number | string }>
    return Number(rows[0]?.n ?? 0)
  }
  return {
    visits: await count('cdr_visit'),
    invoices: await count('cdr_invoice'),
    lines: await count('cdr_line_item'),
    payments: await count('cdr_payment'),
    adjustments: await count('cdr_adjustment'),
  }
}

/** Counts `QueryRunner.query` calls, including the transaction statements around each month. */
async function countStatements(run: () => Promise<void>): Promise<number> {
  let statements = 0
  const runner = AppDataSource.createQueryRunner()
  const proto = Object.getPrototypeOf(runner) as {
    query: (this: unknown, ...args: unknown[]) => Promise<unknown>
  }
  await runner.release()
  const original = proto.query
  proto.query = function (this: unknown, ...args: unknown[]) {
    statements += 1
    return original.apply(this, args)
  }
  try {
    await run()
  } finally {
    proto.query = original
  }
  return statements
}

/** Eighty-four months ending at October 2026, oldest first. */
function monthWindow(): Array<{ year: number; month: number }> {
  const points: Array<{ year: number; month: number }> = []
  let year = 2019
  let month = 11
  for (let i = 0; i < MONTHS; i += 1) {
    points.push({ year, month })
    month += 1
    if (month === 13) {
      month = 1
      year += 1
    }
  }
  return points
}
