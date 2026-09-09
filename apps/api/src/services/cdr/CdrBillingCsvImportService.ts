import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm'
import { IsNull } from 'typeorm'
import { CDR_IMPORT_MECHANISM_BY_KEY } from '@quiver/types'
import {
  buildSunoInvoiceCsvSlimCapture,
  hashSunoInvoiceCsvV1Payload,
} from '../../cdr/adapters/suno/sunoInvoiceCsvHashRecipe'
import {
  projectCdrInvoiceFromSunoCsv,
  projectCdrLineItemFromSunoCsv,
} from '../../cdr/adapters/suno/sunoInvoiceProjections'
import {
  buildBillingCsvReferenceCache,
  resolveBillingCsvReferenceIds,
  type BillingCsvReferenceCache,
} from '../../cdr/adapters/suno/sunoBillingCsvReferenceResolve'
import {
  parseSunoLineItemsCsv,
  type ParsedSunoLineItemsCsv,
  type SunoCsvInvoicePayload,
} from '../../cdr/adapters/suno/sunoLineItemsCsvParser'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { Org } from '../../entities/Org'
import { assertOrgEligibleForCdrWrite } from '../cdrAccess'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'
import { assertAcceptingNewIngest, assertNoRunningIngestForOrg } from './ingestRunRegistry'
import { launchAttendedIngestWork, type AttendedIngestLease, LostOrgIngestLeaseError } from './orgIngestLease'
import { coerceRecordStamp, mergeEqualTrust } from './ingestGraph'

export type BillingImportCounts = {
  invoice: { seen: number; written: number; skipped: number }
  line_item: { seen: number; written: number; skipped: number }
}

export type CdrBillingCsvImportServiceDeps = {
  dataSource: DataSource
}

function emptyBillingCounts(): BillingImportCounts {
  return {
    invoice: { seen: 0, written: 0, skipped: 0 },
    line_item: { seen: 0, written: 0, skipped: 0 },
  }
}

export class CdrBillingCsvImportService {
  constructor(private readonly deps: CdrBillingCsvImportServiceDeps) {}

  async runBillingCsvImport(input: {
    orgId: number
    actorUserId: number | null
    fileName: string
    csvText: string
  }): Promise<{ runSlug: string }> {
    assertAcceptingNewIngest()
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, input.orgId)
    await assertNoRunningIngestForOrg(this.deps.dataSource, input.orgId)

    const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: input.orgId })
    if (org.ehrSystem == null) {
      throw new Error('Org missing ehr_system')
    }

    const parsed = parseSunoLineItemsCsv(input.csvText)

    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const run = await launchAttendedIngestWork({
      dataSource: this.deps.dataSource,
      orgId: input.orgId,
      createRun: async () => {
        const created = runRepo.create({
          orgId: input.orgId,
          ehrSystem: org.ehrSystem,
          importMechanism: CDR_IMPORT_MECHANISM_BY_KEY.get('batch_file')!.code,
          sourceRef: input.fileName,
          actorUserId: input.actorUserId,
          startedAt: new Date(),
          status: 'running',
        })
        await runRepo.save(created)
        return created
      },
      awaitCompletion: false,
      work: (held, lease) =>
        this.executeImportBackground(org, held as CdrIngestionRun, parsed, lease),
      onUnhandledError: (err) => {
        console.error('CDR billing CSV import background failed', err)
      },
    })

    return { runSlug: (run as CdrIngestionRun).slug }
  }

  private async executeImportBackground(
    org: Org,
    run: CdrIngestionRun,
    parsed: ParsedSunoLineItemsCsv,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const counts = emptyBillingCounts()
    let fatal: string | null = null

    try {
      counts.invoice.seen = parsed.invoices.length
      counts.line_item.seen = parsed.rowCount

      const referenceCache = await buildBillingCsvReferenceCache(
        this.deps.dataSource.manager,
        org.id,
        org.ehrSystem!,
      )

      for (const invoice of parsed.invoices) {
        lease.throwIfAborted()
        await this.importInvoiceGroup(org, run, invoice, counts, referenceCache)
      }

      await this.finalizeRun(run, parsed.rowCount, counts, 'succeeded', null)
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      fatal = e instanceof Error ? e.message : String(e)
      await this.finalizeRun(run, parsed.rowCount, counts, 'failed', fatal)
    }
  }

  private async importInvoiceGroup(
    org: Org,
    run: CdrIngestionRun,
    invoice: SunoCsvInvoicePayload,
    counts: BillingImportCounts,
    referenceCache: BillingCsvReferenceCache,
  ): Promise<void> {
    await this.deps.dataSource.transaction(async (manager) => {
      const patient = await manager.getRepository(CdrPatient).findOne({
        where: {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          ehrId: invoice.patient.id,
        },
      })
      if (patient == null) {
        counts.invoice.skipped++
        counts.line_item.skipped += invoice.lines.length
        return
      }

      const slimPayload = buildSunoInvoiceCsvSlimCapture(invoice)
      const { hashVersion, hex } = hashSunoInvoiceCsvV1Payload(invoice)

      const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
        orgId: org.id,
        ehrSystem: org.ehrSystem!,
        ehrRecordKind: 'invoice',
        ehrRecordId: invoice.id,
        payloadHash: hex,
        hashVersion,
        rawPayload: slimPayload,
        runId: run.id,
      })

      const refs = resolveBillingCsvReferenceIds(referenceCache, invoice.clinic, invoice.staff)
      const invoicePartial = projectCdrInvoiceFromSunoCsv(invoice)
      const { id: invoiceId, isNew: invoiceIsNew } = await this.upsertFact(
        manager,
        CdrInvoice,
        org.id,
        org.ehrSystem!,
        {
          ...invoicePartial,
          patientId: patient.id,
          locationId: refs.locationId,
          staffEhrUserId: refs.staffEhrUserId,
        },
        captureId,
      )
      if (invoiceId == null) {
        counts.invoice.skipped++
        return
      }

      if (wasNew && invoiceIsNew) {
        counts.invoice.written++
        await this.auditFact(org.id, run.actorUserId, {
          action: CDR_AUDIT_ACTIONS.invoice.create,
          resourceType: 'cdr_invoice',
          resourceId: invoiceId,
          ehrId: invoice.id,
        })
      }

      const activeLineEhrIds = new Set<string>()
      for (const line of invoice.lines) {
        const linePartial = projectCdrLineItemFromSunoCsv(invoice.id, line)
        if (linePartial.ehrId == null) continue
        activeLineEhrIds.add(linePartial.ehrId)

        const { id: lineId, isNew: lineIsNew } = await this.upsertFact(
          manager,
          CdrLineItem,
          org.id,
          org.ehrSystem!,
          { ...linePartial, invoiceId: String(invoiceId) },
          captureId,
        )
        if (lineId == null) continue
        if (wasNew && lineIsNew) {
          counts.line_item.written++
          await this.auditFact(org.id, run.actorUserId, {
            action: CDR_AUDIT_ACTIONS.lineItem.create,
            resourceType: 'cdr_line_item',
            resourceId: lineId,
            ehrId: linePartial.ehrId,
          })
        }
      }

      await this.deactivateRemovedLines(manager, org.id, String(invoiceId), activeLineEhrIds)
    })
  }

  private async deactivateRemovedLines(
    manager: DataSource['manager'],
    orgId: number,
    invoiceId: string,
    activeLineEhrIds: Set<string>,
  ): Promise<void> {
    const repo = manager.getRepository(CdrLineItem)
    const existing = await repo.find({
      where: { orgId, invoiceId, deactivatedAt: IsNull() },
    })
    const now = new Date()
    for (const row of existing) {
      if (row.ehrId != null && !activeLineEhrIds.has(row.ehrId)) {
        row.deactivatedAt = now
        await repo.save(row)
      }
    }
  }

  private async upsertFact<T extends ObjectLiteral>(
    manager: DataSource['manager'],
    entity: EntityTarget<T>,
    orgId: number,
    ehrSystem: number,
    partial: Partial<T> & { ehrId?: string | null },
    captureId: string,
  ): Promise<{ isNew: boolean; id: string | number | null }> {
    const repo = manager.getRepository(entity)
    let existing: T | null = null
    if (partial.ehrId != null) {
      existing = await repo.findOne({
        where: { orgId, ehrSystem, ehrId: partial.ehrId } as object,
      })
    }

    if (entity === CdrLineItem) {
      const incomingT = coerceRecordStamp((partial as { ehrUpdatedAt?: Date | null }).ehrUpdatedAt)
      const incoming = {
        ...(partial as Record<string, unknown>),
        deactivatedAt: null,
      }
      const merged = mergeEqualTrust({
        entity: 'line_item',
        existing: existing as Record<string, unknown> | null,
        incoming,
        channel: 'ui_report',
        incomingT,
      })
      if (merged.outcome === 'skipped') {
        return { isNew: false, id: null }
      }
      if (existing != null) {
        Object.assign(existing, merged.patch, {
          orgId,
          ehrSystem,
          sourceCaptureId: captureId,
        })
        const saved = await repo.save(existing)
        const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
        return { isNew: false, id: row.id }
      }
      const createdLine = repo.create({
        ...merged.patch,
        orgId,
        ehrSystem,
        ehrId: partial.ehrId,
        sourceCaptureId: captureId,
      } as never)
      const savedLine = await repo.save(createdLine)
      const lineRow = (Array.isArray(savedLine) ? savedLine[0]! : savedLine) as unknown as {
        id: string | number
      }
      return { isNew: true, id: lineRow.id }
    }

    if (existing != null) {
      Object.assign(existing, partial, {
        orgId,
        ehrSystem,
        sourceCaptureId: captureId,
        deactivatedAt: null,
      })
      const saved = await repo.save(existing)
      const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
      return { isNew: false, id: row.id }
    }

    const created = repo.create({
      ...(partial as object),
      orgId,
      ehrSystem,
      sourceCaptureId: captureId,
    } as never)
    const saved = await repo.save(created)
    const row = (Array.isArray(saved) ? saved[0]! : saved) as unknown as { id: string | number }
    return { isNew: true, id: row.id }
  }

  private cdrAuditResourceId(id: string | number): number | null {
    const n = typeof id === 'number' ? id : parseInt(id, 10)
    return Number.isFinite(n) ? n : null
  }

  private async auditFact(
    orgId: number,
    actorUserId: number | null,
    params: {
      action: string
      resourceType: string
      resourceId: string | number
      ehrId: string
    },
  ): Promise<void> {
    const resourceId = this.cdrAuditResourceId(params.resourceId)
    if (resourceId == null) return
    await appendAuditEvent(this.deps.dataSource, {
      action: params.action,
      actorUserId,
      actorOrgId: orgId,
      effectiveOrgId: orgId,
      resourceType: params.resourceType,
      resourceId,
      details: {
        ehrId: params.ehrId,
        source: 'billing_csv_import',
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/cdr-billing-csv-import',
      requestMethod: 'POST',
    })
  }

  private async finalizeRun(
    run: CdrIngestionRun,
    recordsSeen: number,
    counts: BillingImportCounts,
    status: string,
    fatal: string | null,
  ): Promise<void> {
    const recordsWritten = counts.invoice.written
    const recordsSkipped = counts.invoice.skipped + counts.line_item.skipped

    await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
      finishedAt: new Date(),
      status,
      recordsSeen,
      recordsWritten,
      recordsSkipped,
      errorsSummary: {
        ...(fatal != null ? { fatal } : {}),
        records_seen_by_kind: {
          invoice: counts.invoice.seen,
          line_item: counts.line_item.seen,
        },
        records_written_by_kind: {
          invoice: counts.invoice.written,
          line_item: counts.line_item.written,
        },
        records_skipped_by_kind: {
          invoice: counts.invoice.skipped,
          line_item: counts.line_item.skipped,
        },
      },
    })

    await appendAuditEvent(this.deps.dataSource, {
      action: CDR_AUDIT_ACTIONS.ingestionRun.finish,
      actorUserId: run.actorUserId,
      actorOrgId: run.orgId,
      effectiveOrgId: run.orgId,
      resourceType: 'cdr_ingestion_run',
      resourceId: parseInt(run.id, 10),
      details: {
        runSlug: run.slug,
        status,
        importMechanism: 'batch_file',
        recordsSeen,
        recordsWritten,
        recordsSkipped,
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/cdr-billing-csv-import',
      requestMethod: 'POST',
    })
  }
}
