import { afterAll, beforeAll, expect, it } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { activeLineSql, countableInvoiceSql } from '@quiver/definitions'
import { queryInvoicedLocationInstants } from '../../../apps/api/src/services/metrics/invoicedByLocationDay'
import { queryRevenueByLocationMonthly } from '../../../apps/api/src/services/metrics/revenueByLocationMonth'
import { UNATTRIBUTED_LOCATION_ID } from '../../../apps/api/src/services/vcp/vcpAttributedLocation'
import type { TrailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'
import { describeDb } from '../setup'
import { seedOrg } from '../seed/seedOrg'

const ISSUED = new Date('2026-03-15T00:00:00.000Z')
const window = {
  startInclusive: new Date('2026-03-01T00:00:00.000Z'),
  endExclusive: new Date('2026-04-01T00:00:00.000Z'),
  endInclusive: new Date('2026-03-31T00:00:00.000Z'),
  startDateInclusive: '2026-03-01',
  endDateExclusive: '2026-04-01',
  periodStart: '2026-03-01',
  periodEnd: '2026-03-31',
  salesThroughDateExclusive: '2026-04-01',
} satisfies TrailingMonthWindow

describeDb('integration: invoiced and planner revenue share invoice scope', () => {
  let orgId = 0

  beforeAll(async () => {
    const org = await seedOrg(AppDataSource, {
      name: `Revenue parity ${generateSlug()}`,
      type: 2,
      isHipaaCe: true,
    })
    orgId = org.id
    const run = new CdrIngestionRun()
    run.orgId = orgId
    run.importMechanism = 2
    run.sourceRef = 'revenue-parity'
    run.startedAt = new Date()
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
    cap.firstSeenAt = ISSUED
    cap.lastSeenAt = ISSUED
    const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

    const patient = new CdrPatient()
    patient.orgId = orgId
    patient.sourceCaptureId = savedCap.id
    patient.givenName = 'Parity'
    patient.familyName = 'Fixture'
    patient.deactivatedAt = null
    const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)

    const invoice = new CdrInvoice()
    invoice.orgId = orgId
    invoice.patientId = savedPatient.id
    invoice.locationId = null
    invoice.sourceCaptureId = savedCap.id
    invoice.status = null
    invoice.issuedAt = ISSUED
    invoice.totalAmountCents = '15000'
    invoice.deactivatedAt = null
    const saved = await AppDataSource.getRepository(CdrInvoice).save(invoice)

    for (const line of [
      { cents: '10000', dead: false },
      { cents: '5000', dead: true },
    ]) {
      const row = new CdrLineItem()
      row.orgId = orgId
      row.invoiceId = saved.id
      row.sourceCaptureId = savedCap.id
      row.typeCode = 'SERV'
      row.totalAmountCents = line.cents
      row.deactivatedAt = line.dead ? ISSUED : null
      await AppDataSource.getRepository(CdrLineItem).save(row)
    }

    const draft = new CdrInvoice()
    draft.orgId = orgId
    draft.patientId = savedPatient.id
    draft.locationId = null
    draft.sourceCaptureId = savedCap.id
    draft.status = 'draft'
    draft.issuedAt = ISSUED
    draft.totalAmountCents = '9999'
    draft.deactivatedAt = null
    const savedDraft = await AppDataSource.getRepository(CdrInvoice).save(draft)
    const draftLine = new CdrLineItem()
    draftLine.orgId = orgId
    draftLine.invoiceId = savedDraft.id
    draftLine.sourceCaptureId = savedCap.id
    draftLine.typeCode = 'SERV'
    draftLine.totalAmountCents = '9999'
    draftLine.deactivatedAt = null
    await AppDataSource.getRepository(CdrLineItem).save(draftLine)

    const canceled = new CdrInvoice()
    canceled.orgId = orgId
    canceled.patientId = savedPatient.id
    canceled.locationId = null
    canceled.sourceCaptureId = savedCap.id
    canceled.status = 'canceled'
    canceled.issuedAt = ISSUED
    canceled.totalAmountCents = '7777'
    canceled.deactivatedAt = null
    const savedCanceled = await AppDataSource.getRepository(CdrInvoice).save(canceled)
    const canceledLine = new CdrLineItem()
    canceledLine.orgId = orgId
    canceledLine.invoiceId = savedCanceled.id
    canceledLine.sourceCaptureId = savedCap.id
    canceledLine.typeCode = 'SERV'
    canceledLine.totalAmountCents = '7777'
    canceledLine.deactivatedAt = null
    await AppDataSource.getRepository(CdrLineItem).save(canceledLine)

    const deactivated = new CdrInvoice()
    deactivated.orgId = orgId
    deactivated.patientId = savedPatient.id
    deactivated.locationId = null
    deactivated.sourceCaptureId = savedCap.id
    deactivated.status = null
    deactivated.issuedAt = ISSUED
    deactivated.totalAmountCents = '8888'
    deactivated.deactivatedAt = ISSUED
    const savedDeactivated = await AppDataSource.getRepository(CdrInvoice).save(deactivated)
    const deactivatedLine = new CdrLineItem()
    deactivatedLine.orgId = orgId
    deactivatedLine.invoiceId = savedDeactivated.id
    deactivatedLine.sourceCaptureId = savedCap.id
    deactivatedLine.typeCode = 'SERV'
    deactivatedLine.totalAmountCents = '8888'
    deactivatedLine.deactivatedAt = null
    await AppDataSource.getRepository(CdrLineItem).save(deactivatedLine)
  })

  afterAll(async () => {
    if (orgId === 0) return
    for (const table of [
      'cdr_line_item',
      'cdr_invoice',
      'cdr_patient',
      'cdr_source_capture',
      'cdr_ingestion_run',
    ]) {
      await AppDataSource.query(`DELETE FROM ${table} WHERE org_id = ?`, [orgId])
    }
  })

  it('has the cohort receipt table', async () => {
    const receipts = (await AppDataSource.query(
      `
      SELECT TABLE_NAME AS tableName FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'cohort_recompute_receipt'
      `,
    )) as Array<{ tableName: string }>
    expect(receipts).toHaveLength(1)
  })

  it('drops canceled, draft, and deactivated invoices from both scopes', async () => {
    // Planner revenue is delivered and before tax. This compares invoice scope only.
    const scope = (await AppDataSource.query(
      `
      SELECT CAST(line.total_amount_cents AS SIGNED) AS cents
      FROM cdr_line_item line
      INNER JOIN cdr_invoice invoice ON invoice.id = line.invoice_id
      WHERE line.org_id = ?
        AND ${activeLineSql('line')}
        AND ${countableInvoiceSql('invoice')}
      `,
      [orgId],
    )) as Array<{ cents: number | string }>
    const scopeCents = scope.reduce((sum, row) => sum + Number(row.cents), 0)
    expect(scope).toHaveLength(1)

    const revenue = await queryRevenueByLocationMonthly(AppDataSource, {
      orgIds: [orgId],
      window,
    })
    const invoiced = await queryInvoicedLocationInstants(AppDataSource, {
      orgIds: [orgId],
      locationIds: [UNATTRIBUTED_LOCATION_ID],
      window: {
        sql: 'invoice.issued_at >= :start AND invoice.issued_at < :endExclusive',
        params: { start: window.startInclusive, endExclusive: window.endExclusive },
      },
    })
    const revenueCents = revenue.rows.reduce((sum, row) => sum + row.revenueCents, 0)
    const invoicedCents = invoiced.reduce((sum, row) => sum + (Number(row.cents) || 0), 0)
    expect(revenueCents).toBe(scopeCents)
    expect(invoicedCents).toBe(scopeCents)
  })
})
