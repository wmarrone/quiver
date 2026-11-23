import type { DataSource } from 'typeorm'
import { CDR_IMPORT_MECHANISM_BY_KEY, emptyParseRejectedCounts } from '@quiver/types'
import { adaptNoahKbExportAction } from '../../cdr/adapters/suno/noahClinicalAction'
import { isProjectableClinicalAction } from '../../cdr/adapters/suno/noahExportTypeMap'
import {
  NoahKbExportParseError,
  parseNoahKbExportXml,
  type ParsedNoahKbExport,
} from '../../cdr/adapters/suno/noahKbExportParser'
import { resolveOrgPracticeTimezone } from '../../cdr/adapters/suno/sunoPracticeTimezone'
import {
  NoahKbExportPatientResolver,
  stampNoahPatientGuidIfNeeded,
  type NoahKbExportPatientResolveStats,
} from '../../cdr/adapters/suno/noahKbExportPatientResolve'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrVisit } from '../../entities/CdrVisit'
import { Org } from '../../entities/Org'
import { assertOrgEligibleForCdrWrite } from '../cdrAccess'
import {
  emptyNoahClinicalUpsertCounters,
  NOAH_KB_IMPORT_SCOPE_V1,
  upsertNoahClinicalAction,
  type NoahClinicalUpsertCounters,
} from './noahClinicalUpsert'
import { assertAcceptingNewIngest, assertNoRunningIngestForOrg } from './ingestRunRegistry'
import {
  launchAttendedIngestWork,
  type AttendedIngestLease,
  LostOrgIngestLeaseError,
} from './orgIngestLease'

export type NoahKbImportRunStats = NoahKbExportPatientResolveStats & {
  patientsEmpty: number
  actionsSeen: number
  actionsProjectable: number
  measuresWritten: number
  actionsSkipped: number
  decodeFailures: number
  parseRejected: ReturnType<typeof emptyParseRejectedCounts>
  contentDedupSkips: number
  actionsSkippedByScope: { fitg: number; device: number }
  timezoneWarning?: string
}

export type CdrNoahKbExportImportServiceDeps = {
  dataSource: DataSource
}

export class CdrNoahKbExportImportService {
  constructor(private readonly deps: CdrNoahKbExportImportServiceDeps) {}

  async runNoahKbExportImport(input: {
    orgId: number
    actorUserId: number | null
    fileName: string
    xmlText: string
  }): Promise<{ runSlug: string }> {
    assertAcceptingNewIngest()
    await assertOrgEligibleForCdrWrite(this.deps.dataSource, input.orgId)
    await assertNoRunningIngestForOrg(this.deps.dataSource, input.orgId)

    const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: input.orgId })
    if (org.ehrSystem == null) {
      throw new Error('Org missing ehr_system')
    }

    const parsed = parseNoahKbExportXml(input.xmlText)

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
        console.error('CDR NOAH KB export import background failed', err)
      },
    })

    return { runSlug: (run as CdrIngestionRun).slug }
  }

  private async executeImportBackground(
    org: Org,
    run: CdrIngestionRun,
    parsed: ParsedNoahKbExport,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const stats: NoahKbImportRunStats = {
      patientsSeen: 0,
      patientsMatched: 0,
      patientsSkipped: 0,
      patientsAmbiguous: 0,
      patientsMissingDob: 0,
      noahPatientGuidWritten: 0,
      patientsEmpty: parsed.patientsEmpty,
      actionsSeen: 0,
      actionsProjectable: 0,
      measuresWritten: 0,
      actionsSkipped: 0,
      decodeFailures: 0,
      parseRejected: emptyParseRejectedCounts(),
      contentDedupSkips: 0,
      actionsSkippedByScope: { fitg: 0, device: 0 },
    }

    let fatal: string | null = null
    const aggregateCounters = emptyNoahClinicalUpsertCounters()

    try {
      const practiceTimezone = await resolveOrgPracticeTimezone(this.deps.dataSource, org.id)
      if (practiceTimezone != null) {
        stats.timezoneWarning = undefined
      } else {
        stats.timezoneWarning = 'ActionDate parsed as UTC (no practice timezone configured)'
      }

      const resolver = await NoahKbExportPatientResolver.load(this.deps.dataSource.manager, org.id)

      for (const block of parsed.patients) {
        lease.throwIfAborted()
        stats.patientsSeen++
        const outcome = resolver.resolve(block)

        if (outcome.status === 'skipped_no_match') {
          stats.patientsSkipped++
          continue
        }
        if (outcome.status === 'skipped_ambiguous') {
          stats.patientsAmbiguous++
          stats.patientsSkipped++
          continue
        }
        if (outcome.status === 'skipped_no_dob') {
          stats.patientsMissingDob++
          stats.patientsSkipped++
          continue
        }

        stats.patientsMatched++
        const patient = outcome.patient

        await this.deps.dataSource.transaction(async (manager) => {
          if (outcome.guidWritten) {
            const written = await stampNoahPatientGuidIfNeeded(
              manager,
              patient,
              block.noahPatientGuid,
              resolver,
            )
            if (written) stats.noahPatientGuidWritten++
          }
        })

        const visits = await this.deps.dataSource.getRepository(CdrVisit).find({
          where: { orgId: org.id, patientId: patient.id },
        })
        const devicesForMeasures = await this.deps.dataSource.getRepository(CdrPatientDevice).find({
          where: { orgId: org.id, patientId: patient.id },
        })

        for (const action of block.actions) {
          stats.actionsSeen++
          const clinical = adaptNoahKbExportAction(action, block.noahPatientGuid, practiceTimezone)
          if (clinical == null) {
            stats.actionsSkipped++
            continue
          }

          if (
            !isProjectableClinicalAction({
              dataType: clinical.dataType,
              typeOfData: clinical.typeOfData,
              normalized: clinical.normalized,
              actionDescription: clinical.actionDescription,
            })
          ) {
            if (clinical.dataType != null) {
              const route = clinical.typeOfData?.toLowerCase() ?? ''
              if (route.includes('fitting') || route.includes('selection')) {
                stats.actionsSkippedByScope.fitg++
                stats.actionsSkippedByScope.device++
              }
            }
            stats.actionsSkipped++
            continue
          }

          stats.actionsProjectable++
          const counters: NoahClinicalUpsertCounters = emptyNoahClinicalUpsertCounters()

          await upsertNoahClinicalAction({
            dataSource: this.deps.dataSource,
            org,
            run,
            patient,
            clinical,
            scope: NOAH_KB_IMPORT_SCOPE_V1,
            visits,
            devicesForMeasures,
            counters,
            auditSource: 'noah_kb_import',
          })

          this.mergeCounters(aggregateCounters, counters)
          stats.measuresWritten += counters.measuresWritten
          stats.actionsSkipped += counters.skipped
          stats.decodeFailures += counters.decodeFailures
          for (const reason of Object.keys(stats.parseRejected) as Array<
            keyof typeof stats.parseRejected
          >) {
            stats.parseRejected[reason] += counters.parseRejected[reason]
          }
          stats.contentDedupSkips += counters.contentDedupSkips
          stats.actionsSkippedByScope.fitg += counters.actionsSkippedByScope.fitg
          stats.actionsSkippedByScope.device += counters.actionsSkippedByScope.device
        }
      }

      await this.finalizeRun(run, stats, aggregateCounters, 'succeeded', null)
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      fatal = e instanceof Error ? e.message : String(e)
      await this.finalizeRun(run, stats, aggregateCounters, 'failed', fatal)
    }
  }

  private mergeCounters(
    target: NoahClinicalUpsertCounters,
    source: NoahClinicalUpsertCounters,
  ): void {
    target.seen += source.seen
    target.written += source.written
    target.measuresWritten += source.measuresWritten
    target.devicesEnriched += source.devicesEnriched
    target.skipped += source.skipped
    target.decodeFailures += source.decodeFailures
    for (const reason of Object.keys(target.parseRejected) as Array<
      keyof typeof target.parseRejected
    >) {
      target.parseRejected[reason] += source.parseRejected[reason]
    }
    target.contentDedupSkips += source.contentDedupSkips
    target.actionsSkippedByScope.fitg += source.actionsSkippedByScope.fitg
    target.actionsSkippedByScope.device += source.actionsSkippedByScope.device
  }

  private async finalizeRun(
    run: CdrIngestionRun,
    stats: NoahKbImportRunStats,
    counters: NoahClinicalUpsertCounters,
    status: string,
    fatal: string | null,
  ): Promise<void> {
    await this.deps.dataSource.getRepository(CdrIngestionRun).update(run.id, {
      finishedAt: new Date(),
      status,
      recordsSeen: stats.actionsSeen,
      recordsWritten: counters.written,
      recordsSkipped: stats.actionsSkipped + stats.patientsSkipped,
      errorsSummary: {
        ...(fatal != null ? { fatal } : {}),
        noah_kb_import: stats,
        records_seen_by_kind: { noah_clinical: stats.actionsSeen },
        records_written_by_kind: { noah_clinical: counters.written },
        records_skipped_by_kind: { noah_clinical: stats.actionsSkipped },
      },
    })
  }
}

export { NoahKbExportParseError }
