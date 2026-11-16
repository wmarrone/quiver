import { generateSlug } from '@quiver/types'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAdjustment } from '../../../apps/api/src/entities/CdrAdjustment'
import { CdrPatientMeasure } from '../../../apps/api/src/entities/CdrPatientMeasure'
import { RptOrgMonthlyCohortMaterialized } from '../../../apps/api/src/entities/RptOrgMonthlyCohortMaterialized'
import { RptOrgMonthlyCohortMember } from '../../../apps/api/src/entities/RptOrgMonthlyCohortMember'
import { CdrFeeMapping } from '../../../apps/api/src/entities/CdrFeeMapping'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { Org } from '../../../apps/api/src/entities/Org'
import type { TrailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'

export type DeliveryFixture = {
  org: Org
  captureId: string
  location: Location
  patient: CdrPatient
}

const orgIds: number[] = []

export function septemberWindow(): TrailingMonthWindow {
  return {
    startInclusive: new Date('2026-09-01T00:00:00.000Z'),
    endInclusive: new Date('2026-09-30T23:59:59.999Z'),
    endExclusive: new Date('2026-10-01T00:00:00.000Z'),
    startDateInclusive: '2026-09-01',
    endDateExclusive: '2026-10-01',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    salesThroughDateExclusive: '2026-10-01',
  }
}

export function augustSeptemberWindow(): TrailingMonthWindow {
  return {
    ...septemberWindow(),
    startInclusive: new Date('2026-08-01T00:00:00.000Z'),
    startDateInclusive: '2026-08-01',
    periodStart: '2026-08-01',
  }
}

export async function seedDeliveryPractice(name: string): Promise<DeliveryFixture> {
  const org = new Org()
  org.name = `VCP delivery ${name} ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(org)
  orgIds.push(saved.id)

  const run = new CdrIngestionRun()
  run.orgId = saved.id
  run.importMechanism = 2
  run.sourceRef = 'delivery-rule-test'
  run.startedAt = new Date('2026-09-01T00:00:00.000Z')
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = saved.id
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date('2026-09-01T00:00:00.000Z')
  cap.lastSeenAt = new Date('2026-09-01T00:00:00.000Z')
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  const location = new Location()
  location.orgId = saved.id
  location.name = 'Clinic'
  location.type = 'clinic'
  location.timeZone = 'America/Chicago'
  location.internalCode = generateSlug()
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)

  const patient = new CdrPatient()
  patient.orgId = saved.id
  patient.sourceCaptureId = savedCap.id
  patient.givenName = 'Ada'
  patient.familyName = 'Delivery'
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)

  return { org: saved, captureId: savedCap.id, location: savedLocation, patient: savedPatient }
}

export async function seedLocation(fx: DeliveryFixture, name: string): Promise<Location> {
  const location = new Location()
  location.orgId = fx.org.id
  location.name = name
  location.type = 'clinic'
  location.timeZone = 'America/Chicago'
  location.internalCode = generateSlug()
  location.deactivatedAt = null
  return AppDataSource.getRepository(Location).save(location)
}

export async function seedInvoice(
  fx: DeliveryFixture,
  input: {
    issuedAt: Date
    status?: string
    visitId?: string | null
    locationId?: number
    patientId?: number
    lines: ReadonlyArray<{
      typeCode: string
      cents: number
      quantity?: number
      taxCents?: number
      description?: string
      deliveredAt?: Date | null
      returnedAt?: Date | null
      exchangedAt?: Date | null
      deactivated?: boolean
    }>
  },
): Promise<{ invoiceId: string; lineIds: string[] }> {
  const invoice = new CdrInvoice()
  invoice.orgId = fx.org.id
  invoice.patientId = input.patientId ?? fx.patient.id
  invoice.locationId = input.locationId ?? fx.location.id
  invoice.sourceCaptureId = fx.captureId
  invoice.issuedAt = input.issuedAt
  invoice.status = input.status ?? null
  invoice.visitId = input.visitId ?? null
  invoice.totalAmountCents = String(input.lines.reduce((sum, line) => sum + line.cents, 0))
  invoice.deactivatedAt = null
  const saved = await AppDataSource.getRepository(CdrInvoice).save(invoice)
  const lineIds: string[] = []
  for (const item of input.lines) {
    const line = new CdrLineItem()
    line.orgId = fx.org.id
    line.invoiceId = saved.id
    line.sourceCaptureId = fx.captureId
    line.typeCode = item.typeCode
    line.description = item.description ?? null
    line.totalAmountCents = String(item.cents)
    line.lineTaxCents = item.taxCents == null ? null : String(item.taxCents)
    line.quantity = item.quantity == null ? null : String(item.quantity)
    line.deliveredAt = item.deliveredAt ?? null
    line.returnedAt = item.returnedAt ?? null
    line.exchangedAt = item.exchangedAt ?? null
    line.deactivatedAt = item.deactivated === true ? new Date('2026-09-01T00:00:00.000Z') : null
    const savedLine = await AppDataSource.getRepository(CdrLineItem).save(line)
    lineIds.push(savedLine.id)
  }
  return { invoiceId: saved.id, lineIds }
}

export async function seedPatient(fx: DeliveryFixture, familyName: string): Promise<CdrPatient> {
  const patient = new CdrPatient()
  patient.orgId = fx.org.id
  patient.sourceCaptureId = fx.captureId
  patient.givenName = 'Ada'
  patient.familyName = familyName
  patient.deactivatedAt = null
  return AppDataSource.getRepository(CdrPatient).save(patient)
}

/** A completed hearing test: the visit plus an AUDG measure, so the test union includes it. */
export async function seedHearingTest(
  fx: DeliveryFixture,
  input: { scheduledAt: Date; anchor: string; patientId?: number; locationId?: number },
): Promise<CdrVisit> {
  const visit = new CdrVisit()
  visit.orgId = fx.org.id
  visit.patientId = input.patientId ?? fx.patient.id
  visit.locationId = input.locationId ?? fx.location.id
  visit.sourceCaptureId = fx.captureId
  visit.scheduledAt = input.scheduledAt
  visit.scheduledEndAt = new Date(input.scheduledAt.getTime() + 30 * 60 * 1000)
  visit.status = 'completed'
  visit.visitAnchorDate = input.anchor
  visit.deactivatedAt = null
  const saved = await AppDataSource.getRepository(CdrVisit).save(visit)
  const measure = new CdrPatientMeasure()
  measure.orgId = fx.org.id
  measure.patientId = visit.patientId
  measure.visitId = saved.id
  measure.sourceCaptureId = fx.captureId
  measure.classCode = 'AUDG'
  measure.typeCode = 'AUDG'
  measure.noahSource = 'suno_api'
  measure.dataSchemaVersion = 1
  measure.data = {}
  measure.deactivatedAt = null
  await AppDataSource.getRepository(CdrPatientMeasure).save(measure)
  return saved
}

export async function seedCohortMember(
  fx: DeliveryFixture,
  input: { patientId: number; testDate: string; locationId?: number },
): Promise<void> {
  const [year, month] = input.testDate.split('-').map(Number)
  const member = new RptOrgMonthlyCohortMember()
  member.orgId = fx.org.id
  member.locationId = input.locationId ?? fx.location.id
  member.year = year!
  member.month = month!
  member.cohortType = 'new_patient'
  member.patientId = input.patientId
  member.testDate = input.testDate
  member.computedAt = new Date('2026-10-01T00:00:00.000Z')
  member.definitionVersion = DEFINITION_VERSION
  await AppDataSource.getRepository(RptOrgMonthlyCohortMember).save(member)
  const watermark = new RptOrgMonthlyCohortMaterialized()
  watermark.orgId = fx.org.id
  watermark.year = year!
  watermark.month = month!
  watermark.computedAt = new Date('2026-10-01T00:00:00.000Z')
  watermark.definitionVersion = DEFINITION_VERSION
  const existing = await AppDataSource.getRepository(RptOrgMonthlyCohortMaterialized).findOne({
    where: { orgId: fx.org.id, year: year!, month: month! },
  })
  if (existing == null) {
    await AppDataSource.getRepository(RptOrgMonthlyCohortMaterialized).save(watermark)
  }
}

export async function seedVisit(
  fx: DeliveryFixture,
  input: { scheduledAt: Date; status: string; anchor: string | null },
): Promise<CdrVisit> {
  const visit = new CdrVisit()
  visit.orgId = fx.org.id
  visit.patientId = fx.patient.id
  visit.locationId = fx.location.id
  visit.sourceCaptureId = fx.captureId
  visit.scheduledAt = input.scheduledAt
  visit.scheduledEndAt = new Date(input.scheduledAt.getTime() + 30 * 60 * 1000)
  visit.status = input.status
  visit.visitAnchorDate = input.anchor
  visit.deactivatedAt = null
  return AppDataSource.getRepository(CdrVisit).save(visit)
}

export async function seedAdjustment(
  fx: DeliveryFixture,
  input: {
    invoiceId: string
    lineItemId?: string | null
    adjustedAt: Date
    cents: number
    adjustmentType: string | null
    deactivated?: boolean
  },
): Promise<void> {
  const row = new CdrAdjustment()
  row.orgId = fx.org.id
  row.patientId = fx.patient.id
  row.invoiceId = input.invoiceId
  row.lineItemId = input.lineItemId ?? null
  row.sourceCaptureId = fx.captureId
  row.adjustedAt = input.adjustedAt
  row.amountCents = String(input.cents)
  row.adjustmentType = input.adjustmentType
  row.deactivatedAt = input.deactivated === true ? input.adjustedAt : null
  await AppDataSource.getRepository(CdrAdjustment).save(row)
}

export async function seedFeeRole(
  fx: DeliveryFixture,
  description: string,
  feeRole: string,
): Promise<void> {
  const row = new CdrFeeMapping()
  row.orgId = fx.org.id
  row.description = description
  row.feeRole = feeRole
  await AppDataSource.getRepository(CdrFeeMapping).save(row)
}

export async function deleteDeliveryFixtures(): Promise<void> {
  if (!AppDataSource.isInitialized) return
  const ids = [...orgIds]
  orgIds.length = 0
  if (ids.length === 0) return
  await AppDataSource.query(`DELETE FROM cdr_payment WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_adjustment WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_adjustment_type_mapping WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_concession_mapping_revision WHERE org_id IN (?)`, [
    ids,
  ])
  await AppDataSource.query(`DELETE FROM cdr_fee_mapping WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_line_item WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_invoice WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_patient_measure WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM rpt_org_monthly_cohort_member WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id IN (?)`, [
    ids,
  ])
  await AppDataSource.query(
    `DELETE FROM rpt_org_location_monthly_kpi_snapshot WHERE org_id IN (?)`,
    [ids],
  )
  await AppDataSource.query(`DELETE FROM rpt_location_monthly_hours WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_visit WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_patient WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_source_capture WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM cdr_ingestion_run WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM location WHERE org_id IN (?)`, [ids])
  await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [ids])
}
