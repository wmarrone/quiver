import type { DataSource, EntityTarget, ObjectLiteral } from 'typeorm'
import { IsNull } from 'typeorm'
import { CDR_IMPORT_MECHANISM_BY_KEY } from '@quiver/types'
import {
  buildSunoPaymentCsvSlimCapture,
  hashSunoPaymentCsvV1Payload,
} from '../../cdr/adapters/suno/sunoPaymentCsvHashRecipe'
import { resolvePaymentLineItemId } from '../../cdr/adapters/suno/sunoPaymentLineItemResolve'
import {
  applyCdrPaymentUiReportFields,
  projectCdrPaymentFromSunoCsv,
} from '../../cdr/adapters/suno/sunoPaymentProjections'
import {
  parseSunoPaymentsCsv,
  paymentEhrIdForCsvRow,
  type ParsedSunoPaymentsCsv,
  type SunoCsvPaymentPayload,
} from '../../cdr/adapters/suno/sunoPaymentsCsvParser'
import {
  buildBillingCsvReferenceCache,
  resolveBillingCsvReferenceIds,
  type BillingCsvReferenceCache,
} from '../../cdr/adapters/suno/sunoBillingCsvReferenceResolve'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPayment } from '../../entities/CdrPayment'
import { Org } from '../../entities/Org'
import { OrgEhrConnection } from '../../entities/OrgEhrConnection'
import { assertOrgEligibleForCdrWrite } from '../cdrAccess'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'
import { assertAcceptingNewIngest, assertNoRunningIngestForOrg } from './ingestRunRegistry'
import { launchAttendedIngestWork, type AttendedIngestLease, LostOrgIngestLeaseError } from './orgIngestLease'
import { canMergeUiReportOntoBillingFact, isBillingUiReportUpdateOnly } from './billingUiReportMode'
import { orgHasBillingFacts } from './billingRemapGate'
import { findPaymentForUiReportUpdate } from './sunoFeed/remapBillingIds'

type PaymentsUiReportContext = {
  updateOnly: boolean
}

export type PaymentsImportCounts = {
  payment: { seen: number; written: number; skipped: number }
}

export type CdrPaymentsCsvImportServiceDeps = {
  dataSource: DataSource
}

function emptyPaymentsCounts(): PaymentsImportCounts {
  return {
    payment: { seen: 0, written: 0, skipped: 0 },
  }
}

export class CdrPaymentsCsvImportService {
  constructor(private readonly deps: CdrPaymentsCsvImportServiceDeps) {}

  async runPaymentsCsvImport(input: {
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

    const parsed = parseSunoPaymentsCsv(input.csvText)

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
        console.error('CDR payments CSV import background failed', err)
      },
    })

    return { runSlug: (run as CdrIngestionRun).slug }
  }

  private async executeImportBackground(
    org: Org,
    run: CdrIngestionRun,
    parsed: ParsedSunoPaymentsCsv,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const counts = emptyPaymentsCounts()
    let fatal: string | null = null

    try {
      counts.payment.seen = parsed.rowCount

      const referenceCache = await buildBillingCsvReferenceCache(
        this.deps.dataSource.manager,
        org.id,
        org.ehrSystem!,
      )
      const uiReport = await this.loadPaymentsUiReportContext(org.id)

      for (const payment of parsed.payments) {
        lease.throwIfAborted()
        await this.importPaymentRow(org, run, payment, counts, referenceCache, uiReport)
      }

      await this.finalizeRun(run, parsed.rowCount, counts, 'succeeded', null)
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      fatal = e instanceof Error ? e.message : String(e)
      await this.finalizeRun(run, parsed.rowCount, counts, 'failed', fatal)
    }
  }

  private async loadPaymentsUiReportContext(orgId: number): Promise<PaymentsUiReportContext> {
    const connection = await this.deps.dataSource.getRepository(OrgEhrConnection).findOne({
      where: { orgId },
    })
    const remappedAt = connection?.billingIdsRemappedAt ?? null
    const hasBillingFacts =
      remappedAt == null ? await orgHasBillingFacts(this.deps.dataSource, orgId) : false
    return {
      updateOnly: isBillingUiReportUpdateOnly({
        billingIdsRemappedAt: remappedAt,
        hasBillingFacts,
      }),
    }
  }

  private async importPaymentRow(
    org: Org,
    run: CdrIngestionRun,
    payment: SunoCsvPaymentPayload,
    counts: PaymentsImportCounts,
    referenceCache: BillingCsvReferenceCache,
    uiReport: PaymentsUiReportContext,
  ): Promise<void> {
    await this.deps.dataSource.transaction(async (manager) => {
      const patient = await manager.getRepository(CdrPatient).findOne({
        where: {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          ehrId: payment.patient.id,
        },
      })
      if (patient == null) {
        counts.payment.skipped++
        return
      }

      let invoiceId: string | null = null
      let lineItemId: string | null = null

      const invoice = await manager.getRepository(CdrInvoice).findOne({
        where: {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          ehrId: payment.invoice_number,
          deactivatedAt: IsNull(),
        },
      })
      if (invoice != null) {
        invoiceId = invoice.id
        const lines = await manager.getRepository(CdrLineItem).find({
          where: {
            orgId: org.id,
            invoiceId: invoice.id,
            deactivatedAt: IsNull(),
          },
        })
        lineItemId = resolvePaymentLineItemId(lines, {
          productType: payment.product_type,
          productSubtype: payment.product_subtype,
          description: payment.description,
        })
      } else if (uiReport.updateOnly) {
        counts.payment.skipped++
        return
      }

      const slimPayload = buildSunoPaymentCsvSlimCapture(payment)
      const ehrRecordId = paymentEhrIdForCsvRow(payment)
      const { hashVersion, hex } = hashSunoPaymentCsvV1Payload(payment)

      const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
        orgId: org.id,
        ehrSystem: org.ehrSystem!,
        ehrRecordKind: 'payment',
        ehrRecordId,
        payloadHash: hex,
        hashVersion,
        rawPayload: slimPayload,
        runId: run.id,
      })

      const refs = resolveBillingCsvReferenceIds(referenceCache, payment.clinic, payment.staff)
      const paymentPartial = projectCdrPaymentFromSunoCsv(payment, {
        patientId: patient.id,
        invoiceId,
        lineItemId,
        locationId: refs.locationId,
        staffEhrUserId: refs.staffEhrUserId,
      })

      if (uiReport.updateOnly) {
        delete paymentPartial.deactivatedAt
        const paymentRepo = manager.getRepository(CdrPayment)
        const found = await findPaymentForUiReportUpdate(paymentRepo, {
          orgId: org.id,
          ehrSystem: org.ehrSystem!,
          syntheticEhrId: paymentPartial.ehrId ?? null,
          chargeId: payment.charge_id,
          kind: paymentPartial.transactionType === 'refund' ? 'refund' : 'payment',
        })
        if (found == null || !canMergeUiReportOntoBillingFact(found.legacyEhrId)) {
          counts.payment.skipped++
          return
        }
        delete paymentPartial.ehrId
        const { id: paymentId, isNew: paymentIsNew } = await this.upsertFact(
          manager,
          CdrPayment,
          org.id,
          org.ehrSystem!,
          paymentPartial,
          captureId,
          { existing: found, updateOnly: true },
        )
        if (paymentId == null) {
          counts.payment.skipped++
          return
        }
        if (wasNew && paymentIsNew) {
          counts.payment.written++
          await this.auditFact(org.id, run.actorUserId, {
            action: CDR_AUDIT_ACTIONS.payment.create,
            resourceType: 'cdr_payment',
            resourceId: paymentId,
            ehrId: ehrRecordId,
          })
        }
        return
      }

      const { id: paymentId, isNew: paymentIsNew } = await this.upsertFact(
        manager,
        CdrPayment,
        org.id,
        org.ehrSystem!,
        paymentPartial,
        captureId,
      )
      if (paymentId == null) {
        counts.payment.skipped++
        return
      }

      if (wasNew && paymentIsNew) {
        counts.payment.written++
        await this.auditFact(org.id, run.actorUserId, {
          action: CDR_AUDIT_ACTIONS.payment.create,
          resourceType: 'cdr_payment',
          resourceId: paymentId,
          ehrId: ehrRecordId,
        })
      }
    })
  }

  private async upsertFact<T extends ObjectLiteral>(
    manager: DataSource['manager'],
    entity: EntityTarget<T>,
    orgId: number,
    ehrSystem: number,
    partial: Partial<T> & { ehrId?: string | null },
    captureId: string,
    opts?: { existing?: T | null; updateOnly?: boolean },
  ): Promise<{ isNew: boolean; id: string | number | null }> {
    const repo = manager.getRepository(entity)
    let existing: T | null = opts?.existing ?? null
    if (existing == null && partial.ehrId != null) {
      existing = await repo.findOne({
        where: { orgId, ehrSystem, ehrId: partial.ehrId } as object,
      })
    }

    if (opts?.updateOnly === true && existing == null) {
      return { isNew: false, id: null }
    }

    if (existing != null) {
      const incoming: Partial<CdrPayment> = { ...(partial as Partial<CdrPayment>) }
      if (opts?.updateOnly !== true) {
        incoming.deactivatedAt = null
      }
      applyCdrPaymentUiReportFields(existing as unknown as CdrPayment, incoming)
      Object.assign(existing, {
        orgId,
        ehrSystem,
        sourceCaptureId: captureId,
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
        source: 'payments_csv_import',
      },
      ipAddress: '127.0.0.1',
      requestPath: '/internal/cdr-payments-csv-import',
      requestMethod: 'POST',
    })
  }

  private async finalizeRun(
    run: CdrIngestionRun,
    recordsSeen: number,
    counts: PaymentsImportCounts,
    status: string,
    fatal: string | null,
  ): Promise<void> {
    const recordsWritten = counts.payment.written
    const recordsSkipped = counts.payment.skipped

    await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
      finishedAt: new Date(),
      status,
      recordsSeen,
      recordsWritten,
      recordsSkipped,
      errorsSummary: {
        ...(fatal != null ? { fatal } : {}),
        records_seen_by_kind: {
          payment: counts.payment.seen,
        },
        records_written_by_kind: {
          payment: counts.payment.written,
        },
        records_skipped_by_kind: {
          payment: counts.payment.skipped,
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
      requestPath: '/internal/cdr-payments-csv-import',
      requestMethod: 'POST',
    })
  }
}
