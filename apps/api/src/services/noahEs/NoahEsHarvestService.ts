import {
  CDR_IMPORT_MECHANISM_BY_KEY,
  NOAH_PARSE_REJECTION_REASONS,
  emptyParseRejectedCounts,
  requireNoahEsEhrSystem,
} from '@quiver/types'
import type { DataSource, EntityManager } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { NoahKbExportPatientResolver } from '../../cdr/adapters/suno/noahKbExportPatientResolve'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { NoahEsConnection } from '../../entities/NoahEsConnection'
import { CdrPatient } from '../../entities/CdrPatient'
import { Org } from '../../entities/Org'
import {
  NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
  appendNoahEsAuditFailOpen,
} from './noahEsAuditFailureLog'
import { supersedePriorNoahEsCaptures } from '../cdr/CdrCaptureUpsert'
import { placeNoahEsCapture } from './noahEsCurrentCapture'
import { writeNoahEsAction } from './noahEsActionWrite'
import { createHarvestHeartbeat } from '../cdr/harvestHeartbeat'
import {
  assertAcceptingNewIngest,
  IngestAcceptingClosedError,
  isAcceptingNewIngest,
  registerInFlightIngest,
  unregisterInFlightIngest,
} from '../cdr/ingestRunRegistry'
import {
  launchAttendedIngestWork,
  LostOrgIngestLeaseError,
  type AttendedIngestLease,
} from '../cdr/orgIngestLease'
import {
  noteCommittedRejections,
  storedParseRejection,
} from '../../cdr/adapters/noahEs/noahParseRejection'
import { capNoahEsPayload, hashNoahEsCapture, hashRefusedCapture } from './noahEsCapturePayload'
import {
  demographicColumnsToWrite,
  readNoahEsChartDemographics,
  readNoahEsPatientNo,
  type NoahEsDemographicColumn,
  type NoahEsDemographicPatch,
} from './noahEsPatientDemographics'
import {
  NoahEsClientCredentialsRejected,
  NoahEsUpstreamError,
  type NoahEsApiClient,
} from './NoahEsApiClient'
import {
  NOAH_ES_HARVEST_PAGE_SIZE,
  noahEsActionDataFmt,
  noahEsHarvestIdempotencyKey,
} from './noahEsHarvestHttp'
import {
  emptyNoahEsHarvestCounts,
  runNoahEsBackfill,
  type NoahEsHarvestCounts,
  type NoahEsPatientHandling,
} from './noahEsHarvestLoop'
import {
  logNoahEsGuidReuse,
  readDeletedGuidTombstone,
  stampNoahPatientGuidUsing,
} from './noahEsLifecycleWriter'
import { NoahEsNotConnectedError, type NoahEsConnectionService } from './noahEsConnectionService'
import { readNoahEsPatientGuid } from './noahEsPatientRead'
import type { NoahEsHarvestRunSummary } from '@quiver/types'

/** PatientNo stays off until Suno confirms it equals `cdr_patient.ehr_id`. */
const MATCH_PATIENT_NO = false

const SOURCE_REF = 'noah-es-backfill'

const DEMOGRAPHIC_COLUMNS: Record<NoahEsDemographicColumn, string> = {
  givenName: 'given_name',
  familyName: 'family_name',
  middleName: 'middle_name',
  email: 'email',
  phone: 'phone',
  addressLine1: 'address_line1',
  addressLine2: 'address_line2',
  city: 'city',
  state: 'state',
  country: 'country',
  postalCode: 'postal_code',
  dateOfBirth: 'date_of_birth',
}

export class NoahEsHarvestService {
  constructor(
    private readonly deps: {
      dataSource: DataSource
      connections: NoahEsConnectionService
      api: NoahEsApiClient
    },
  ) {}

  async start(orgSlug: string, actorUserId: number): Promise<{ runSlug: string }> {
    assertAcceptingNewIngest()
    const { orgId } = await this.deps.connections.assertHarvestAllowed(orgSlug)
    const noahEs = requireNoahEsEhrSystem().code
    const mechanism = CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code
    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const run = await launchAttendedIngestWork({
      dataSource: this.deps.dataSource,
      orgId,
      awaitCompletion: false,
      createRun: async () => {
        const created = runRepo.create({
          orgId,
          ehrSystem: noahEs,
          importMechanism: mechanism,
          sourceRef: SOURCE_REF,
          actorUserId,
          startedAt: new Date(),
          status: 'running',
          errorsSummary: harvestErrorsSummary(emptyNoahEsHarvestCounts()),
        })
        await runRepo.save(created)
        await this.audit(created, actorUserId, CDR_AUDIT_ACTIONS.ingestionRun.start, 'running')
        return created
      },
      work: (held, lease) => this.execute(orgSlug, held as CdrIngestionRun, lease),
      onUnhandledError: (err) => {
        console.error(
          'NOAH ES harvest background failed',
          err instanceof Error ? err.name : 'error',
        )
      },
    })
    return { runSlug: (run as CdrIngestionRun).slug }
  }

  /**
   * Burst collapse. Caller holds the `collapse` lease. Pending events are marked
   * collapsed only after this finishes succeeded or partial.
   */
  async runCollapse(
    orgSlug: string,
    orgId: number,
    lease: AttendedIngestLease,
  ): Promise<'succeeded' | 'partial' | 'failed'> {
    const noahEs = requireNoahEsEhrSystem().code
    const mechanism = CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code
    const runRepo = this.deps.dataSource.getRepository(CdrIngestionRun)
    const created = runRepo.create({
      orgId,
      ehrSystem: noahEs,
      importMechanism: mechanism,
      sourceRef: 'noah-es-collapse',
      actorUserId: null,
      startedAt: new Date(),
      status: 'running',
      errorsSummary: harvestErrorsSummary(emptyNoahEsHarvestCounts()),
    })
    await runRepo.save(created)
    registerInFlightIngest({
      runId: created.id,
      orgId,
      sourceRef: 'noah-es-collapse',
    })
    try {
      if (!isAcceptingNewIngest()) {
        created.status = 'interrupted'
        created.finishedAt = new Date()
        await runRepo.save(created)
        return 'failed'
      }
      await this.audit(created, null, CDR_AUDIT_ACTIONS.ingestionRun.start, 'running')
      await this.execute(orgSlug, created, lease)
      return created.status === 'partial' || created.status === 'succeeded'
        ? created.status
        : 'failed'
    } finally {
      unregisterInFlightIngest(created.id)
    }
  }

  async eventBacklog(orgSlug: string): Promise<{
    pendingCount: number
    oldestPendingAgeSeconds: number | null
  }> {
    const org = await this.deps.dataSource.getRepository(Org).findOne({ where: { slug: orgSlug } })
    if (org == null) return { pendingCount: 0, oldestPendingAgeSeconds: null }
    const connection = await this.deps.dataSource.getRepository(NoahEsConnection).findOne({
      where: { orgId: org.id },
    })
    if (connection == null) return { pendingCount: 0, oldestPendingAgeSeconds: null }
    const rows = (await this.deps.dataSource.query(
      `SELECT COUNT(*) AS n, MIN(created_at) AS oldest
        FROM noah_es_event WHERE connection_id = ? AND status = 'pending'`,
      [connection.id],
    )) as Array<{ n: number | string; oldest: Date | string | null }>
    const pendingCount = Number(rows[0]?.n ?? 0)
    const oldest = rows[0]?.oldest == null ? null : new Date(rows[0].oldest)
    return {
      pendingCount,
      oldestPendingAgeSeconds:
        oldest == null ? null : Math.max(0, Math.floor((Date.now() - oldest.getTime()) / 1000)),
    }
  }

  async latestSummary(orgSlug: string): Promise<NoahEsHarvestRunSummary | null> {
    const org = await this.deps.dataSource.getRepository(Org).findOne({
      where: { slug: orgSlug },
    })
    if (org == null) return null
    const noahEs = requireNoahEsEhrSystem().code
    const mechanism = CDR_IMPORT_MECHANISM_BY_KEY.get('api_harvest')!.code
    const run = await this.deps.dataSource.getRepository(CdrIngestionRun).findOne({
      where: {
        orgId: org.id,
        ehrSystem: noahEs,
        importMechanism: mechanism,
        sourceRef: SOURCE_REF,
      },
      order: { id: 'DESC' },
    })
    if (run == null) return null
    return harvestRunSummary(run)
  }

  private async execute(
    orgSlug: string,
    run: CdrIngestionRun,
    lease: AttendedIngestLease,
  ): Promise<void> {
    const counts = emptyNoahEsHarvestCounts()
    const heartbeat = createHarvestHeartbeat(async () => {
      await this.flush(run, counts)
      await lease.renew()
    })
    try {
      let grant: Awaited<ReturnType<NoahEsConnectionService['readGrantForHarvest']>>
      try {
        const trigger = run.actorUserId == null ? 'collapse_harvest' : 'harvest'
        grant = await this.deps.connections.readGrantForHarvest(
          orgSlug,
          async (event) => {
            await appendNoahEsAuditFailOpen(this.deps.dataSource, {
              phrase: NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
              event: {
                action: event.action,
                actorUserId: run.actorUserId,
                actorOrgId: event.actorOrgId,
                effectiveOrgId: event.actorOrgId,
                resourceType: event.resourceType,
                resourceId: event.resourceId,
                details: {
                  requestSlug: event.requestSlug,
                  outcome: event.outcome,
                  ...(event.trigger != null ? { trigger: event.trigger } : {}),
                },
                ipAddress: '127.0.0.1',
                requestPath: '/internal/noah-es-harvest',
                requestMethod: 'POST',
              },
              outcome: event.outcome,
              noahEsEventId: null,
            })
          },
          { trigger },
        )
      } catch (err) {
        if (err instanceof NoahEsClientCredentialsRejected) {
          counts.credentialsRejected = true
          counts.stopReason = 'credentials_rejected'
          await this.settle(run, counts, 'failed')
          return
        }
        if (err instanceof NoahEsNotConnectedError) {
          counts.stopReason = 'not_connected'
          await this.settle(run, counts, 'stopped')
          return
        }
        counts.stopReason = 'list_failed'
        await this.settle(run, counts, 'failed')
        return
      }
      if (!grant.connected) {
        counts.stopReason = 'not_connected'
        await this.settle(run, counts, 'stopped')
        return
      }
      const org = await this.deps.dataSource.getRepository(Org).findOneByOrFail({ id: grant.orgId })
      const noahEs = requireNoahEsEhrSystem().code
      const resolver = await this.deps.dataSource.transaction((manager) =>
        NoahKbExportPatientResolver.load(manager, org.id),
      )
      const patients = new Map<string, CdrPatient>()
      const result = await runNoahEsBackfill({
        pageSize: NOAH_ES_HARVEST_PAGE_SIZE,
        runSlug: run.slug,
        grantedDataTypes: new Set(grant.grantedDataTypeCodes),
        idempotencyKey: (skip) => noahEsHarvestIdempotencyKey(run.slug, skip),
        counts,
        throwIfAborted: () => lease.throwIfAborted(),
        heartbeat: () => heartbeat.tick(),
        searchPatients: (skip, idempotencyKey) =>
          this.deps.api.searchPatientPage({
            apiBaseUrl: grant.apiBaseUrl,
            tenantId: grant.tenantId,
            skip,
            take: NOAH_ES_HARVEST_PAGE_SIZE,
            idempotencyKey,
          }),
        listSessions: async (patientId, skip) => {
          try {
            return await this.deps.api.listSessionPage({
              apiBaseUrl: grant.apiBaseUrl,
              tenantId: grant.tenantId,
              patientId,
              skip,
              take: NOAH_ES_HARVEST_PAGE_SIZE,
            })
          } catch (err) {
            if (err instanceof NoahEsClientCredentialsRejected) throw err
            return { kind: 'failed' as const }
          }
        },
        listActions: async (patientId, sessionId, skip) => {
          try {
            return await this.deps.api.listActionPage({
              apiBaseUrl: grant.apiBaseUrl,
              tenantId: grant.tenantId,
              patientId,
              sessionId,
              skip,
              take: NOAH_ES_HARVEST_PAGE_SIZE,
            })
          } catch (err) {
            if (err instanceof NoahEsClientCredentialsRejected) throw err
            return { kind: 'failed' as const }
          }
        },
        getAction: async (patientId, sessionId, actionId, dataTypeCode) => {
          try {
            return await this.deps.api.getAction({
              apiBaseUrl: grant.apiBaseUrl,
              tenantId: grant.tenantId,
              patientId,
              sessionId,
              actionId,
              dataFmt: noahEsActionDataFmt(dataTypeCode),
            })
          } catch (err) {
            if (err instanceof NoahEsClientCredentialsRejected) throw err
            return { kind: 'failed' as const }
          }
        },
        onPatient: (chart) =>
          this.persistPatient({
            org,
            run,
            resolver,
            noahEs,
            chart,
            counts,
            patients,
          }),
        onAction: (patientId, actionId, body, sessionId) =>
          this.persistAction({
            org,
            run,
            patient: patients.get(patientId) ?? null,
            actionId,
            body,
            counts,
            sessionId,
          }),
      })
      await heartbeat.tick(true)
      await this.settle(run, counts, result.status)
    } catch (err) {
      if (err instanceof LostOrgIngestLeaseError) throw err
      if (
        err instanceof IngestAcceptingClosedError ||
        (err instanceof Error && err.message === 'ingest_closed')
      ) {
        await this.settle(run, counts, 'interrupted')
        return
      }
      if (
        !(err instanceof NoahEsUpstreamError) &&
        !(err instanceof NoahEsClientCredentialsRejected)
      ) {
        console.error('NOAH ES harvest failed', err instanceof Error ? err.name : 'error')
      }
      if (err instanceof NoahEsClientCredentialsRejected) {
        counts.credentialsRejected = true
        counts.stopReason = counts.stopReason ?? 'credentials_rejected'
      }
      if (err instanceof NoahEsUpstreamError) {
        counts.stopReason = counts.stopReason ?? 'list_failed'
      }
      await this.settle(run, counts, 'failed')
    }
  }

  async persistPatient(input: {
    org: Org
    run: CdrIngestionRun
    resolver: NoahKbExportPatientResolver
    noahEs: number
    chart: unknown
    counts: NoahEsHarvestCounts
    patients: Map<string, CdrPatient>
  }): Promise<NoahEsPatientHandling> {
    const guid = readNoahEsPatientGuid(input.chart)
    if (guid == null) return { kind: 'failed' }
    const retired = await readDeletedGuidTombstone(this.deps.dataSource, input.org.id, guid)
    if (retired?.kind === 'deleted') {
      logNoahEsGuidReuse('harvest', input.run.id)
      return { kind: 'guid_reuse' }
    }
    if (retired != null) return { kind: 'guid_reuse' }
    const capped = capNoahEsPayload(input.chart)
    const refused = capped.refusedJson != null
    noteOmitted(input.counts, capped.omittedPaths)
    const hashed = refused
      ? hashRefusedCapture(capped.refusedJson!)
      : hashNoahEsCapture(capped.value)
    const demographics = readNoahEsChartDemographics(capped.value)
    input.counts.demographicFieldsSkipped += demographics.skippedFields.length
    try {
      const outcome = await this.deps.dataSource.transaction(async (manager) => {
        const capture = await placeNoahEsCapture(manager, {
          refused,
          orgId: input.org.id,
          ehrSystem: input.noahEs,
          ehrRecordKind: 'patient',
          ehrRecordId: guid,
          payloadHash: hashed.hex,
          hashVersion: hashed.hashVersion,
          rawPayload: refused ? null : capped.value,
          omittedPaths: capped.omittedPaths,
          parseRejections: capped.rejections.map(storedParseRejection),
          runId: input.run.id,
        })
        const captureId = capture.captureId
        const resolved = input.resolver.resolveForEs(
          {
            noahPatientGuid: guid,
            firstName: demographics.patch.givenName ?? null,
            lastName: demographics.patch.familyName ?? null,
            dateOfBirth: demographics.patch.dateOfBirth ?? null,
            patientNo: readNoahEsPatientNo(capped.value),
          },
          { matchPatientNo: MATCH_PATIENT_NO },
        )
        const keepCurrent = async () => {
          if (refused) return
          await supersedePriorNoahEsCaptures(manager, {
            orgId: input.org.id,
            ehrSystem: input.noahEs,
            ehrRecordKind: 'patient',
            ehrRecordId: guid,
            keepCaptureId: captureId,
          })
        }
        if (resolved.status === 'skipped_ambiguous') {
          await keepCurrent()
          return { resolved, capture, declined: false as const }
        }
        if (resolved.status === 'matched') {
          await this.fillMatchedPatient(
            manager,
            resolved.patient,
            demographics.patch,
            input.noahEs,
            guid,
          )
          input.resolver.registerGuid(resolved.patient, guid)
          await keepCurrent()
          return { resolved, capture, declined: false as const }
        }
        if (refused) {
          // A refused chart has no readable names. Do not mint a patient with no
          // demographics; the rejection stays on the capture only.
          return { resolved, capture, declined: true as const }
        }
        const created = manager.getRepository(CdrPatient).create({
          orgId: input.org.id,
          ehrSystem: input.noahEs,
          ehrId: guid,
          noahPatientGuid: guid,
          sourceCaptureId: captureId,
          givenName: demographics.patch.givenName ?? null,
          familyName: demographics.patch.familyName ?? null,
          middleName: demographics.patch.middleName ?? null,
          dateOfBirth: demographics.patch.dateOfBirth ?? null,
          email: demographics.patch.email ?? null,
          phone: demographics.patch.phone ?? null,
          addressLine1: demographics.patch.addressLine1 ?? null,
          addressLine2: demographics.patch.addressLine2 ?? null,
          city: demographics.patch.city ?? null,
          state: demographics.patch.state ?? null,
          country: demographics.patch.country ?? null,
          postalCode: demographics.patch.postalCode ?? null,
        })
        await manager.getRepository(CdrPatient).save(created)
        input.resolver.registerCreated(created)
        await keepCurrent()
        return { resolved, capture, declined: false as const }
      })
      noteCommittedRejections({
        wasNew: outcome.capture.wasNew,
        orgId: input.org.id,
        captureSlug: outcome.capture.slug ?? outcome.capture.captureId,
        rejections: capped.rejections,
        counts: input.counts,
      })
      if (outcome.declined) return { kind: 'refused' }
      const resolved = outcome.resolved
      if (resolved.status === 'skipped_ambiguous') return { kind: 'ambiguous' }
      if (resolved.status === 'matched') {
        input.patients.set(guid, resolved.patient)
        if (resolved.matchBy === 'patient_no') return { kind: 'actions', match: 'patient_no' }
        if (resolved.matchBy === 'name') return { kind: 'actions', match: 'name' }
        return { kind: 'actions', match: 'guid' }
      }
      const created = input.resolver.resolveForEs(
        {
          noahPatientGuid: guid,
          firstName: demographics.patch.givenName ?? null,
          lastName: demographics.patch.familyName ?? null,
          dateOfBirth: demographics.patch.dateOfBirth ?? null,
        },
        { matchPatientNo: false },
      )
      if (created.status === 'matched') input.patients.set(guid, created.patient)
      if (resolved.status === 'create_without_dob') {
        return { kind: 'actions', match: 'created_without_birth_date' }
      }
      return { kind: 'actions', match: 'created' }
    } catch (err) {
      console.error('NOAH ES patient capture failed', err instanceof Error ? err.name : 'error')
      return { kind: 'failed' }
    }
  }

  private async fillMatchedPatient(
    manager: EntityManager,
    patient: CdrPatient,
    incoming: NoahEsDemographicPatch,
    noahEs: number,
    guid: string,
  ): Promise<void> {
    const ownedByNoahEs = patient.ehrSystem === noahEs
    const patch = demographicColumnsToWrite(patient, incoming, ownedByNoahEs)
    const sets: string[] = []
    const params: unknown[] = []
    for (const [key, value] of Object.entries(patch) as Array<[NoahEsDemographicColumn, string]>) {
      const column = DEMOGRAPHIC_COLUMNS[key]
      sets.push(ownedByNoahEs ? `${column} = ?` : `${column} = COALESCE(${column}, ?)`)
      params.push(value)
    }
    if (sets.length > 0) {
      sets.push('updated_at = NOW(3)')
      params.push(patient.id)
      await manager.query(`UPDATE cdr_patient SET ${sets.join(', ')} WHERE id = ?`, params)
    }
    if (patient.noahPatientGuid == null) {
      const stamped = await stampNoahPatientGuidUsing(manager, {
        orgId: patient.orgId,
        patientId: patient.id,
        guid,
      })
      if (stamped) patient.noahPatientGuid = guid
    }
  }

  async persistAction(input: {
    org: Org
    run: CdrIngestionRun
    patient: CdrPatient | null
    actionId: string
    body: unknown
    counts: NoahEsHarvestCounts
    sessionId?: string | null
  }): Promise<'measure' | 'capture_only' | 'measure_failed' | 'failed'> {
    return writeNoahEsAction({
      dataSource: this.deps.dataSource,
      org: input.org,
      run: input.run,
      patient: input.patient,
      actionId: input.actionId,
      body: input.body,
      counts: input.counts,
      sessionId: input.sessionId ?? null,
      moveKbMeasure: true,
    })
  }

  private async flush(run: CdrIngestionRun, counts: NoahEsHarvestCounts): Promise<void> {
    run.recordsSeen = counts.patientsSeen + counts.actionsSeen
    run.recordsWritten =
      counts.patientsCreated + counts.patientsCreatedWithoutBirthDate + counts.measuresWritten
    run.recordsSkipped =
      counts.patientsAmbiguous + counts.actionsCaptureOnly + counts.actionsSkippedDenied
    run.errorsSummary = harvestErrorsSummary(counts)
    await this.deps.dataSource.getRepository(CdrIngestionRun).save(run)
  }

  private async settle(
    run: CdrIngestionRun,
    counts: NoahEsHarvestCounts,
    status: 'succeeded' | 'partial' | 'stopped' | 'failed' | 'interrupted',
  ): Promise<void> {
    run.status = status
    run.finishedAt = new Date()
    await this.flush(run, counts)
    await this.audit(run, run.actorUserId, CDR_AUDIT_ACTIONS.ingestionRun.finish, status)
  }

  private async audit(
    run: CdrIngestionRun,
    actorUserId: number | null,
    action: string,
    status: string,
  ): Promise<void> {
    await appendNoahEsAuditFailOpen(this.deps.dataSource, {
      phrase: NOAH_ES_HARVEST_AUDIT_FAILED_PHRASE,
      event: {
        action,
        actorUserId,
        actorOrgId: run.orgId,
        effectiveOrgId: run.orgId,
        resourceType: 'cdr_ingestion_run',
        resourceId: Number.parseInt(run.id, 10),
        details: { runSlug: run.slug, source: run.sourceRef, status },
        ipAddress: '127.0.0.1',
        requestPath: '/internal/noah-es-harvest',
        requestMethod: 'POST',
      },
      outcome: status,
      noahEsEventId: null,
    })
  }
}

function noteOmitted(counts: NoahEsHarvestCounts, paths: readonly string[]): void {
  for (const path of paths) {
    counts.fieldsOmitted[path] = (counts.fieldsOmitted[path] ?? 0) + 1
  }
}

export function harvestErrorsSummary(counts: NoahEsHarvestCounts): Record<string, unknown> {
  return {
    records_seen_by_kind: {
      patient: counts.patientsSeen,
      patient_action: counts.actionsSeen,
    },
    records_written_by_kind: {
      patient: counts.patientsCreated + counts.patientsCreatedWithoutBirthDate,
      patient_measure: counts.measuresWritten,
    },
    records_skipped_by_kind: {
      patient: counts.patientsAmbiguous,
      patient_action: counts.actionsCaptureOnly + counts.actionsSkippedDenied,
    },
    noah_es: {
      patientsMatchedByGuid: counts.patientsMatchedByGuid,
      patientsMatchedByPatientNo: counts.patientsMatchedByPatientNo,
      patientsMatchedByName: counts.patientsMatchedByName,
      patientsCreated: counts.patientsCreated,
      patientsCreatedWithoutBirthDate: counts.patientsCreatedWithoutBirthDate,
      patientsAmbiguous: counts.patientsAmbiguous,
      patientsFailed: counts.patientsFailed,
      actionsCaptured: counts.actionsCaptured,
      measuresWritten: counts.measuresWritten,
      measuresFailed: counts.measuresFailed,
      actionsCaptureOnly: counts.actionsCaptureOnly,
      actionsSkippedDenied: counts.actionsSkippedDenied,
      actionsForbidden: counts.actionsForbidden,
      actionsFailed: counts.actionsFailed,
      fieldsOmitted: counts.fieldsOmitted,
      parseRejected: counts.parseRejected,
      demographicFieldsSkipped: counts.demographicFieldsSkipped,
      actionIdMissing: counts.actionIdMissing,
      sessionIdMissing: counts.sessionIdMissing,
      credentialsRejected: counts.credentialsRejected,
      stopReason: counts.stopReason,
      patientsSeen: counts.patientsSeen,
    },
  }
}

export function harvestRunSummary(run: CdrIngestionRun): NoahEsHarvestRunSummary | null {
  const status = run.status
  if (
    status !== 'running' &&
    status !== 'succeeded' &&
    status !== 'partial' &&
    status !== 'stopped' &&
    status !== 'failed' &&
    status !== 'interrupted'
  ) {
    return null
  }
  const noah = run.errorsSummary?.noah_es
  const record = noah != null && typeof noah === 'object' ? (noah as Record<string, unknown>) : {}
  return {
    status,
    patientsSeen: numberField(record, 'patientsSeen'),
    patientsFailed: numberField(record, 'patientsFailed'),
    actionsCaptured: numberField(record, 'actionsCaptured'),
    measuresWritten: numberField(record, 'measuresWritten'),
    measuresFailed: numberField(record, 'measuresFailed'),
    actionsCaptureOnly: numberField(record, 'actionsCaptureOnly'),
    actionsSkippedDenied: numberField(record, 'actionsSkippedDenied'),
    parseRejected: parseRejectedField(record.parseRejected),
    actionIdMissing: record.actionIdMissing === true,
    stopReason: stopReasonField(record.stopReason),
  }
}

function stopReasonField(value: unknown): NoahEsHarvestRunSummary['stopReason'] {
  if (
    value === 'not_connected' ||
    value === 'credentials_rejected' ||
    value === 'list_failed' ||
    value === 'failure_cap'
  ) {
    return value
  }
  return null
}

function parseRejectedField(value: unknown): NoahEsHarvestRunSummary['parseRejected'] {
  const counts = emptyParseRejectedCounts()
  if (value == null || typeof value !== 'object') return counts
  const record = value as Record<string, unknown>
  for (const reason of NOAH_PARSE_REJECTION_REASONS) {
    const count = record[reason]
    if (typeof count === 'number' && Number.isFinite(count)) counts[reason] = count
  }
  return counts
}

function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
