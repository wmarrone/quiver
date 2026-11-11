import { expect, it } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAdjustment } from '../../../apps/api/src/entities/CdrAdjustment'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { Location } from '../../../apps/api/src/entities/Location'
import { CdrAdjustmentTypeMapping } from '../../../apps/api/src/entities/CdrAdjustmentTypeMapping'
import { describeDb } from '../setup'
import { detailsOf, installCohortRecomputeFixture } from '../rpt/cohortRecomputeFixture'

const TYPE = 'SAMPLE_ADJ_TYPE_A'

describeDb('QVR-117 adjustment type mapping API', () => {
  const fx = installCohortRecomputeFixture()

  async function seedPopulation(): Promise<void> {
    const run = new CdrIngestionRun()
    run.orgId = fx.org.id
    run.slug = generateSlug()
    run.importMechanism = 2
    run.sourceRef = 'mapping-test'
    run.startedAt = new Date('2026-09-01T00:00:00.000Z')
    run.status = 'succeeded'
    const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
    const capture = new CdrSourceCapture()
    capture.orgId = fx.org.id
    capture.slug = generateSlug()
    capture.firstRunId = savedRun.id
    capture.lastRunId = savedRun.id
    capture.ehrSystem = 1
    capture.ehrRecordKind = 'invoice'
    capture.ehrRecordId = generateSlug()
    capture.payloadHash = 'b'.repeat(64)
    capture.hashVersion = 1
    capture.rawPayload = {}
    capture.firstSeenAt = new Date('2026-09-01T00:00:00.000Z')
    capture.lastSeenAt = new Date('2026-09-01T00:00:00.000Z')
    const savedCapture = await AppDataSource.getRepository(CdrSourceCapture).save(capture)
    const location = new Location()
    location.orgId = fx.org.id
    location.name = 'Clinic'
    location.type = 'clinic'
    location.timeZone = 'America/Chicago'
    location.internalCode = generateSlug()
    location.deactivatedAt = null
    const savedLocation = await AppDataSource.getRepository(Location).save(location)
    const patient = new CdrPatient()
    patient.orgId = fx.org.id
    patient.sourceCaptureId = savedCapture.id
    patient.givenName = 'Ada'
    patient.familyName = 'Mapping'
    patient.deactivatedAt = null
    const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
    const invoice = new CdrInvoice()
    invoice.orgId = fx.org.id
    invoice.patientId = savedPatient.id
    invoice.locationId = savedLocation.id
    invoice.sourceCaptureId = savedCapture.id
    invoice.issuedAt = new Date('2026-09-15T15:00:00.000Z')
    invoice.totalAmountCents = '1000'
    invoice.deactivatedAt = null
    const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)
    const line = new CdrLineItem()
    line.orgId = fx.org.id
    line.invoiceId = savedInvoice.id
    line.sourceCaptureId = savedCapture.id
    line.typeCode = 'HAID'
    line.totalAmountCents = '1000'
    line.quantity = '1'
    line.deliveredAt = new Date('2026-09-15T15:00:00.000Z')
    line.deactivatedAt = null
    await AppDataSource.getRepository(CdrLineItem).save(line)
    const adjustment = new CdrAdjustment()
    adjustment.orgId = fx.org.id
    adjustment.patientId = savedPatient.id
    adjustment.invoiceId = savedInvoice.id
    adjustment.sourceCaptureId = savedCapture.id
    adjustment.adjustedAt = new Date('2026-09-20T15:00:00.000Z')
    adjustment.amountCents = '-400'
    adjustment.adjustmentType = TYPE
    adjustment.description = 'Synthetic sample concession for one patient'
    adjustment.deactivatedAt = null
    await AppDataSource.getRepository(CdrAdjustment).save(adjustment)
  }

  it('AC-1: create, change, and delete write audit rows and bump the revision', async () => {
    await seedPopulation()
    const created = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: TYPE, role: 'price_concession' })
    expect(created.status).toBe(200)
    const changed = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: TYPE, role: 'write_off' })
    expect(changed.status).toBe(200)
    const listed = await fx.adminAgent.get('/api/cdr/adjustment-type-mappings')
    expect(listed.status).toBe(200)
    expect(listed.headers['cache-control']).toBe('private, no-store')
    const row = listed.body.rows.find(
      (item: { adjustmentType: string }) => item.adjustmentType === TYPE,
    )
    expect(row.role).toBe('write_off')
    expect(row.example).toContain('Synthetic sample')
    expect(listed.body.currentRevision).toBe(2)
    expect(listed.body.otherTypeCount).toBe(0)

    const audits = (await AppDataSource.query(
      `SELECT action, resource_type AS resourceType, resource_id AS resourceId, details
         FROM audit_log
        WHERE effective_org_id = ?
          AND action IN (
            'cdr_adjustment_type_mapping.create',
            'cdr_adjustment_type_mapping.update',
            'cdr_adjustment_type_mapping.sample_read',
            'scheduled_work.enqueue'
          )`,
      [fx.org.id],
    )) as Array<Record<string, unknown>>
    const create = audits.find((row) => row.action === 'cdr_adjustment_type_mapping.create')
    const update = audits.find((row) => row.action === 'cdr_adjustment_type_mapping.update')
    expect(detailsOf(create!)).toEqual({
      adjustmentType: TYPE,
      oldRole: null,
      newRole: 'price_concession',
    })
    expect(detailsOf(update!)).toEqual({
      adjustmentType: TYPE,
      oldRole: 'price_concession',
      newRole: 'write_off',
    })
    expect(create?.resourceType).toBe('cdr_adjustment_type_mapping')
    const sample = audits.find((row) => row.action === 'cdr_adjustment_type_mapping.sample_read')
    expect(detailsOf(sample!)).toMatchObject({ typeCount: 1, examplesReturned: 1 })
    expect(JSON.stringify(sample?.details)).not.toContain('Synthetic sample')
    expect(audits.some((row) => row.action === 'scheduled_work.enqueue')).toBe(true)

    const removed = await fx.adminAgent.delete(
      `/api/cdr/adjustment-type-mappings/${row.slug as string}`,
    )
    expect(removed.status).toBe(200)
    const after = await fx.adminAgent.get('/api/cdr/adjustment-type-mappings')
    expect(
      after.body.rows.find((item: { adjustmentType: string }) => item.adjustmentType === TYPE).role,
    ).toBeNull()
  })

  it('AC-1: saving the role a type already has does not audit, bump, or queue a rebuild', async () => {
    const first = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: TYPE, role: 'write_off' })
    expect(first.status).toBe(200)
    const beforeAudits = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM audit_log WHERE effective_org_id = ? AND action LIKE 'cdr_adjustment_type_mapping.%'`,
      [fx.org.id],
    )) as Array<{ n: number | string }>
    const beforeRevision = (await AppDataSource.query(
      `SELECT current_revision AS currentRevision FROM cdr_concession_mapping_revision WHERE org_id = ?`,
      [fx.org.id],
    )) as Array<{ currentRevision: number | string }>
    const beforeWork = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM scheduled_work_item WHERE org_id = ?`,
      [fx.org.id],
    )) as Array<{ n: number | string }>
    const same = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: TYPE, role: 'write_off' })
    expect(same.status).toBe(200)
    const afterAudits = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM audit_log WHERE effective_org_id = ? AND action LIKE 'cdr_adjustment_type_mapping.%'`,
      [fx.org.id],
    )) as Array<{ n: number | string }>
    const afterRevision = (await AppDataSource.query(
      `SELECT current_revision AS currentRevision FROM cdr_concession_mapping_revision WHERE org_id = ?`,
      [fx.org.id],
    )) as Array<{ currentRevision: number | string }>
    const afterWork = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM scheduled_work_item WHERE org_id = ?`,
      [fx.org.id],
    )) as Array<{ n: number | string }>
    expect(Number(afterAudits[0]?.n)).toBe(Number(beforeAudits[0]?.n))
    expect(afterRevision).toEqual(beforeRevision)
    expect(Number(afterWork[0]?.n)).toBe(Number(beforeWork[0]?.n))
  })

  it('AC-1: a type outside the population is rejected and does not bump the revision', async () => {
    const before = await AppDataSource.query(
      `SELECT current_revision AS currentRevision FROM cdr_concession_mapping_revision WHERE org_id = ?`,
      [fx.org.id],
    )
    const rejected = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: 'NOT_A_LIVE_TYPE', role: 'write_off' })
    expect(rejected.status).toBe(400)
    expect(rejected.body.title).toBe('Invalid adjustment type')
    expect(JSON.stringify(rejected.body)).not.toContain('NOT_A_LIVE_TYPE')
    const blank = await fx.adminAgent
      .put('/api/cdr/adjustment-type-mappings')
      .send({ adjustmentType: '   ', role: 'write_off' })
    expect(blank.status).toBe(400)
    expect(blank.body.title).toBe('Invalid request')
    const after = await AppDataSource.query(
      `SELECT current_revision AS currentRevision FROM cdr_concession_mapping_revision WHERE org_id = ?`,
      [fx.org.id],
    )
    expect(after).toEqual(before)
  })

  it('AC-2: a foreign slug is the same 404 as a missing slug, and a limited caller is refused', async () => {
    const foreign = new CdrAdjustmentTypeMapping()
    foreign.orgId = fx.foreignOrg.id
    foreign.adjustmentType = TYPE
    foreign.role = 'price_concession'
    const saved = await AppDataSource.getRepository(CdrAdjustmentTypeMapping).save(foreign)
    const missing = await fx.adminAgent.delete(
      `/api/cdr/adjustment-type-mappings/${generateSlug()}`,
    )
    const otherOrg = await fx.adminAgent.delete(`/api/cdr/adjustment-type-mappings/${saved.slug}`)
    expect(missing.status).toBe(404)
    expect(otherOrg.status).toBe(404)
    expect(otherOrg.body).toEqual(missing.body)

    expect((await fx.unitsAgent.get('/api/cdr/adjustment-type-mappings')).status).toBe(403)
    expect(
      (
        await fx.unitsAgent
          .put('/api/cdr/adjustment-type-mappings')
          .send({ adjustmentType: TYPE, role: 'write_off' })
      ).status,
    ).toBe(403)
    expect((await fx.bareAgent.get('/api/cdr/adjustment-type-mappings')).status).toBe(403)
    const switched = await fx.adminAgent
      .get('/api/cdr/adjustment-type-mappings')
      .set('x-org-context', fx.foreignOrg.slug)
    expect(switched.status).toBe(403)
  })
})
