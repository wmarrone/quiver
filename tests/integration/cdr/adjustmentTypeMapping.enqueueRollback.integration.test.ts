import { expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAdjustment } from '../../../apps/api/src/entities/CdrAdjustment'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { Location } from '../../../apps/api/src/entities/Location'
import { describeDb } from '../setup'
import { installCohortRecomputeFixture } from '../rpt/cohortRecomputeFixture'

vi.mock('../../../apps/api/src/services/workQueue/scheduledWorkQueue', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<
      typeof import('../../../apps/api/src/services/workQueue/scheduledWorkQueue')
    >()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    enqueueVcpPrecompute: vi.fn(async () => {
      throw new Error('enqueue failed')
    }),
  }
})

const TYPE = 'ENQUEUE_ROLLBACK_TYPE'

describeDb('QVR-117 mapping enqueue rolls back with the write', () => {
  const fx = installCohortRecomputeFixture()

  it('AC-5: a failed enqueue rolls back the mapping, the audit row, and the revision', async () => {
    await seedPopulation(fx.org.id)
    const before = await writtenState(fx.org.id)
    const saved = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: TYPE, role: 'write_off' })
    expect(saved.status).toBeGreaterThanOrEqual(400)
    expect(await writtenState(fx.org.id)).toEqual(before)
  })
})

async function writtenState(orgId: number) {
  const mapping = (await AppDataSource.query(
    `SELECT COUNT(*) AS n FROM cdr_adjustment_type_mapping WHERE org_id = ? AND adjustment_type = ?`,
    [orgId, TYPE],
  )) as Array<{ n: number | string }>
  const audit = (await AppDataSource.query(
    `SELECT COUNT(*) AS n FROM audit_log
      WHERE effective_org_id = ? AND action LIKE 'cdr_adjustment_type_mapping.%'`,
    [orgId],
  )) as Array<{ n: number | string }>
  const revision = (await AppDataSource.query(
    `SELECT current_revision AS currentRevision FROM cdr_concession_mapping_revision WHERE org_id = ?`,
    [orgId],
  )) as Array<{ currentRevision: number | string }>
  const work = (await AppDataSource.query(
    `SELECT COUNT(*) AS n FROM scheduled_work_item WHERE org_id = ? AND origin = 'concession-mapping'`,
    [orgId],
  )) as Array<{ n: number | string }>
  return {
    mapping: Number(mapping[0]?.n ?? 0),
    audit: Number(audit[0]?.n ?? 0),
    revision: revision[0]?.currentRevision == null ? null : Number(revision[0].currentRevision),
    work: Number(work[0]?.n ?? 0),
  }
}

async function seedPopulation(orgId: number): Promise<void> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'enqueue-rollback'
  run.startedAt = new Date('2026-09-01T00:00:00.000Z')
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const capture = new CdrSourceCapture()
  capture.orgId = orgId
  capture.slug = generateSlug()
  capture.firstRunId = savedRun.id
  capture.lastRunId = savedRun.id
  capture.ehrSystem = 1
  capture.ehrRecordKind = 'invoice'
  capture.ehrRecordId = generateSlug()
  capture.payloadHash = 'c'.repeat(64)
  capture.hashVersion = 1
  capture.rawPayload = {}
  capture.firstSeenAt = new Date('2026-09-01T00:00:00.000Z')
  capture.lastSeenAt = new Date('2026-09-01T00:00:00.000Z')
  const savedCapture = await AppDataSource.getRepository(CdrSourceCapture).save(capture)
  const location = new Location()
  location.orgId = orgId
  location.name = 'Clinic'
  location.type = 'clinic'
  location.timeZone = 'America/Chicago'
  location.internalCode = generateSlug()
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCapture.id
  patient.givenName = 'Ada'
  patient.familyName = 'Rollback'
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
  const invoice = new CdrInvoice()
  invoice.orgId = orgId
  invoice.patientId = savedPatient.id
  invoice.locationId = savedLocation.id
  invoice.sourceCaptureId = savedCapture.id
  invoice.issuedAt = new Date('2026-09-15T15:00:00.000Z')
  invoice.totalAmountCents = '1000'
  invoice.deactivatedAt = null
  const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)
  const line = new CdrLineItem()
  line.orgId = orgId
  line.invoiceId = savedInvoice.id
  line.sourceCaptureId = savedCapture.id
  line.typeCode = 'HAID'
  line.totalAmountCents = '1000'
  line.quantity = '1'
  line.deliveredAt = new Date('2026-09-15T15:00:00.000Z')
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)
  const adjustment = new CdrAdjustment()
  adjustment.orgId = orgId
  adjustment.patientId = savedPatient.id
  adjustment.invoiceId = savedInvoice.id
  adjustment.sourceCaptureId = savedCapture.id
  adjustment.adjustedAt = new Date('2026-09-20T15:00:00.000Z')
  adjustment.amountCents = '-400'
  adjustment.adjustmentType = TYPE
  adjustment.description = 'Synthetic rollback concession'
  adjustment.deactivatedAt = null
  await AppDataSource.getRepository(CdrAdjustment).save(adjustment)
}
