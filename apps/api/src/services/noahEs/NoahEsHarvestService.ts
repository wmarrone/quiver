import { CDR_IMPORT_MECHANISM_BY_KEY, requireNoahEsEhrSystem } from '@quiver/types'
import type { DataSource, EntityManager } from 'typeorm'
import { IsNull } from 'typeorm'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { projectNoahEsStoredAction } from '../../cdr/adapters/noahEs/noahEsActionProject'
import { NoahKbExportPatientResolver } from '../../cdr/adapters/suno/noahKbExportPatientResolve'
import { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrVisit } from '../../entities/CdrVisit'
import { Org } from '../../entities/Org'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { upsertCdrSourceCapture } from '../cdr/CdrCaptureUpsert'
import { createHarvestHeartbeat } from '../cdr/harvestHeartbeat'
import { pickKbMeasureToMove } from '../cdr/noahEsKbMeasureMove'
import { measureLookupEhrSystem, upsertMeasureRow } from '../cdr/noahClinicalUpsert'
import { assertAcceptingNewIngest } from '../cdr/ingestRunRegistry'
import {
  launchAttendedIngestWork,
  LostOrgIngestLeaseError,
  type AttendedIngestLease,
} from '../cdr/orgIngestLease'
import { capNoahEsPayload, hashNoahEsCapture } from './noahEsCapturePayload'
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
import { NOAH_ES_HARVEST_PAGE_SIZE, noahEsHarvestIdempotencyKey } from './noahEsHarvestHttp'
import {
  emptyNoahEsHarvestCounts,
  runNoahEsBackfill,
  type NoahEsHarvestCounts,
  type NoahEsPatientHandling,
} from './noahEsHarvestLoop'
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
        grant = await this.deps.connections.readGrantForHarvest(orgSlug, async (event) => {
          try {
            await appendAuditEvent(this.deps.dataSource, {
              action: event.action,
              actorUserId: run.actorUserId,
              actorOrgId: event.actorOrgId,
              effectiveOrgId: event.actorOrgId,
              resourceType: event.resourceType,
              resourceId: event.resourceId,
              details: { requestSlug: event.requestSlug, outcome: event.outcome },
              ipAddress: '127.0.0.1',
              requestPath: '/internal/noah-es-harvest',
              requestMethod: 'POST',
            })
          } catch (auditErr) {
            console.error(
              'NOAH ES harvest audit failed',
              auditErr instanceof Error ? auditErr.name : 'error',
            )
          }
        })
      } catch (err) {
        if (err instanceof NoahEsClientCredentialsRejected) {
          counts.credentialsRejected = true
          counts.stopReason = 'credentials_rejected'
        } else if (err instanceof NoahEsNotConnectedError) {
          counts.stopReason = 'not_connected'
        } else {
          counts.stopReason = 'list_failed'
        }
        await this.settle(run, counts, 'failed')
        return
      }
      if (!grant.connected) {
        counts.stopReason = 'not_connected'
        await this.settle(run, counts, 'failed')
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
        getAction: async (patientId, sessionId, actionId) => {
          try {
            return await this.deps.api.getAction({
              apiBaseUrl: grant.apiBaseUrl,
              tenantId: grant.tenantId,
              patientId,
              sessionId,
              actionId,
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
        onAction: (patientId, actionId, body) =>
          this.persistAction({
            org,
            run,
            patient: patients.get(patientId) ?? null,
            actionId,
            body,
            counts,
          }),
      })
      await heartbeat.tick(true)
      await this.settle(run, counts, result.status)
    } catch (err) {
      if (err instanceof LostOrgIngestLeaseError) throw err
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
    const capped = capNoahEsPayload(input.chart)
    noteOmitted(input.counts, capped.omittedPaths)
    const hashed = hashNoahEsCapture(capped.value)
    const demographics = readNoahEsChartDemographics(capped.value)
    input.counts.demographicFieldsSkipped += demographics.skippedFields.length
    try {
      const outcome = await this.deps.dataSource.transaction(async (manager) => {
        const { captureId } = await upsertCdrSourceCapture(manager, {
          orgId: input.org.id,
          ehrSystem: input.noahEs,
          ehrRecordKind: 'patient',
          ehrRecordId: guid,
          payloadHash: hashed.hex,
          hashVersion: hashed.hashVersion,
          rawPayload: capped.value,
          runId: input.run.id,
        })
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
        if (resolved.status === 'skipped_ambiguous') return resolved
        if (resolved.status === 'matched') {
          await this.fillMatchedPatient(
            manager,
            resolved.patient,
            demographics.patch,
            input.noahEs,
            guid,
          )
          input.resolver.registerGuid(resolved.patient, guid)
          return resolved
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
        return resolved
      })
      if (outcome.status === 'skipped_ambiguous') return { kind: 'ambiguous' }
      if (outcome.status === 'matched') {
        input.patients.set(guid, outcome.patient)
        if (outcome.matchBy === 'patient_no') return { kind: 'actions', match: 'patient_no' }
        if (outcome.matchBy === 'name') return { kind: 'actions', match: 'name' }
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
      if (outcome.status === 'create_without_dob') {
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
    if (patient.noahPatientGuid == null) {
      sets.push('noah_patient_guid = ?')
      params.push(guid)
    }
    if (sets.length === 0) return
    sets.push('updated_at = NOW(3)')
    params.push(patient.id)
    await manager.query(`UPDATE cdr_patient SET ${sets.join(', ')} WHERE id = ?`, params)
    if (patient.noahPatientGuid == null) patient.noahPatientGuid = guid
  }

  async persistAction(input: {
    org: Org
    run: CdrIngestionRun
    patient: CdrPatient | null
    actionId: string
    body: unknown
    counts: NoahEsHarvestCounts
  }): Promise<'measure' | 'capture_only' | 'measure_failed' | 'failed'> {
    if (input.patient == null) return 'failed'
    const actionId = input.actionId.trim().toLowerCase()
    if (actionId.length === 0) return 'failed'
    const capped = capNoahEsPayload(input.body)
    noteOmitted(input.counts, capped.omittedPaths)
    const hashed = hashNoahEsCapture(capped.value)
    const noahEs = requireNoahEsEhrSystem().code
    let capture: { captureId: string; wasNew: boolean }
    try {
      capture = await this.deps.dataSource.transaction((manager) =>
        upsertCdrSourceCapture(manager, {
          orgId: input.org.id,
          ehrSystem: noahEs,
          ehrRecordKind: 'patient_action',
          ehrRecordId: actionId,
          payloadHash: hashed.hex,
          hashVersion: hashed.hashVersion,
          rawPayload: capped.value,
          runId: input.run.id,
        }),
      )
    } catch (err) {
      console.error('NOAH ES action capture failed', err instanceof Error ? err.name : 'error')
      return 'failed'
    }
    let projected: ReturnType<typeof projectNoahEsStoredAction>
    try {
      projected = projectNoahEsStoredAction(capped.value)
    } catch (err) {
      console.error('NOAH ES action projection failed', err instanceof Error ? err.name : 'error')
      return 'measure_failed'
    }
    if (projected.kind !== 'measure') return 'capture_only'
    try {
      await this.deps.dataSource.transaction(async (manager) => {
        const actionGuid = projected.measure.partial.ehrId
        const existing = await manager.getRepository(CdrPatientMeasure).findOne({
          where: {
            orgId: input.org.id,
            ehrSystem: measureLookupEhrSystem(input.patient!, input.org),
            ehrId: actionGuid,
          },
        })
        if (existing == null) {
          const rows = await manager.getRepository(CdrPatientMeasure).find({
            where: {
              orgId: input.org.id,
              patientId: input.patient!.id,
              typeCode: projected.measure.partial.typeCode,
              deactivatedAt: IsNull(),
            },
          })
          const picked = pickKbMeasureToMove(rows, {
            observedAt: projected.measure.observedAt,
            data: projected.measure.partial.data,
          })
          if (picked != null && picked.ehrId != null && picked.ehrId !== actionGuid) {
            const row = rows.find((candidate) => candidate.ehrId === picked.ehrId)
            if (row != null) {
              row.ehrId = actionGuid
              await manager.getRepository(CdrPatientMeasure).save(row)
            }
          }
        }
        const visits = await manager.getRepository(CdrVisit).find({
          where: { orgId: input.org.id, patientId: input.patient!.id },
        })
        const devices = await manager.getRepository(CdrPatientDevice).find({
          where: { orgId: input.org.id, patientId: input.patient!.id },
        })
        await upsertMeasureRow({
          dataSource: this.deps.dataSource,
          manager,
          org: input.org,
          run: input.run,
          patient: input.patient!,
          measureResult: projected.measure,
          visits,
          devicesForMeasures: devices,
          auditSource: 'noah_es_harvest',
          clinicalSource: 'noah_es_api',
          prewrittenCapture: capture,
        })
      })
      return 'measure'
    } catch (err) {
      console.error('NOAH ES measure write failed', err instanceof Error ? err.name : 'error')
      return 'measure_failed'
    }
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
    status: 'succeeded' | 'partial' | 'failed',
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
    try {
      await appendAuditEvent(this.deps.dataSource, {
        action,
        actorUserId,
        actorOrgId: run.orgId,
        effectiveOrgId: run.orgId,
        resourceType: 'cdr_ingestion_run',
        resourceId: Number.parseInt(run.id, 10),
        details: { runSlug: run.slug, source: SOURCE_REF, status },
        ipAddress: '127.0.0.1',
        requestPath: '/internal/noah-es-harvest',
        requestMethod: 'POST',
      })
    } catch (err) {
      console.error('NOAH ES harvest audit failed', err instanceof Error ? err.name : 'error')
    }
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

function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
