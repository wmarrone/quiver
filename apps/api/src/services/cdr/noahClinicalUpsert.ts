import { createHash } from 'node:crypto'
import type { DataSource, EntityManager } from 'typeorm'
import type {
  NoahClinicalAction,
  NoahClinicalActionSource,
} from '../../cdr/adapters/suno/noahClinicalAction'
import { hashSunoNoahActionV1Capture } from '../../cdr/adapters/suno/sunoNoahActionHashRecipe'
import {
  buildNoahDeviceEnrichmentFromClinicalAction,
  inferNoahProductTypeCode,
  mergeNoahEnrichmentIntoDevice,
  modelsMatch,
  type NoahDeviceEnrichment,
} from '../../cdr/adapters/suno/sunoNoahDeviceEnrichment'
import { buildFittingMeasureFromClinicalAction } from '../../cdr/adapters/suno/sunoFittingMeasureProjections'
import { extractNoahSessionPatientGuid } from '../../cdr/adapters/suno/sunoNoahActionSlimCapture'
import {
  buildMeasureCaptureFromClinicalAction,
  type MeasureProjectionResult,
} from '../../cdr/adapters/suno/sunoPatientMeasureProjections'
import { routeNoahClinicalDataType } from '../../cdr/adapters/suno/noahExportTypeMap'
import { canonicalizeJson } from '../../cdr/adapters/suno/sunoPatientHashRecipe'
import { noahSessionIdFromCapturePayload } from '../bullseye/noahSessionFromCapture'
import type { EarSideKey } from '../../cdr/adapters/suno/sunoEarSide'
import type { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import type { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import type { CdrVisit } from '../../entities/CdrVisit'
import type { Org } from '../../entities/Org'
import { stampNoahPatientGuid } from '../noahEs/noahEsLifecycleWriter'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { audgDataBytesEqual } from './audgBackfillAccounting'
import {
  carryForwardStoredHearingLevel,
  type CarryForwardResult,
} from '../../cdr/audiogram/splConversion/carryForwardStoredHearingLevel'
import { getActiveAudgReferenceTable } from '../../cdr/audiogram/splConversion/referenceTable'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'
import { mergeNoahMeasureByRank, type NoahMeasureMergeApplied } from './noahMeasureSourceRank'
import { resolveDeviceForMeasure } from './resolveDeviceForMeasure'
import { resolveVisitForMeasure } from './resolveVisitForMeasure'

export { carryForwardStoredHearingLevel, type CarryForwardResult }

export type NoahClinicalUpsertScope = {
  clinicalMeasures: boolean
  fitgMeasures: boolean
  deviceEnrichment: boolean
}

export const NOAH_CLINICAL_SCOPE_MEASURES_ONLY: NoahClinicalUpsertScope = {
  clinicalMeasures: true,
  fitgMeasures: false,
  deviceEnrichment: false,
}

export const NOAH_CLINICAL_SCOPE_FULL: NoahClinicalUpsertScope = {
  clinicalMeasures: true,
  fitgMeasures: true,
  deviceEnrichment: true,
}

export const NOAH_KB_IMPORT_SCOPE_V1: NoahClinicalUpsertScope = {
  clinicalMeasures: true,
  fitgMeasures: false,
  deviceEnrichment: false,
}

export function scopeFromMeasuresOnly(measuresOnly?: boolean): NoahClinicalUpsertScope {
  return measuresOnly ? NOAH_CLINICAL_SCOPE_MEASURES_ONLY : NOAH_CLINICAL_SCOPE_FULL
}

export type NoahClinicalUpsertCounters = {
  seen: number
  written: number
  measuresWritten: number
  devicesEnriched: number
  skipped: number
  decodeFailures: number
  contentDedupSkips: number
  actionsSkippedByScope: { fitg: number; device: number }
}

export function emptyNoahClinicalUpsertCounters(): NoahClinicalUpsertCounters {
  return {
    seen: 0,
    written: 0,
    measuresWritten: 0,
    devicesEnriched: 0,
    skipped: 0,
    decodeFailures: 0,
    contentDedupSkips: 0,
    actionsSkippedByScope: { fitg: 0, device: 0 },
  }
}

const CONTENT_DEDUP_WINDOW_MS = 60_000

export function hashMeasureDataForDedup(data: Record<string, unknown>): string {
  const body = canonicalizeJson(data)
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

function hashMeasureData(data: Record<string, unknown>): string {
  return hashMeasureDataForDedup(data)
}

/** ±60s identity: hash match first, else the unique window row. */
export async function findContentDedupCandidate(
  manager: EntityManager,
  orgId: number,
  ehrSystem: number,
  patientId: number,
  typeCode: string,
  earSide: EarSideKey,
  observedAt: Date,
  projectedData: Record<string, unknown>,
): Promise<CdrPatientMeasure | null> {
  const repo = manager.getRepository(CdrPatientMeasure)
  const windowStart = new Date(observedAt.getTime() - CONTENT_DEDUP_WINDOW_MS)
  const windowEnd = new Date(observedAt.getTime() + CONTENT_DEDUP_WINDOW_MS)

  const candidates = await repo
    .createQueryBuilder('m')
    .where('m.org_id = :orgId', { orgId })
    .andWhere('m.patient_id = :patientId', { patientId })
    .andWhere('m.ehr_system = :ehrSystem', { ehrSystem })
    .andWhere('m.type_code = :typeCode', { typeCode })
    .andWhere('m.observed_at >= :windowStart', { windowStart })
    .andWhere('m.observed_at <= :windowEnd', { windowEnd })
    .andWhere('m.deactivated_at IS NULL')
    .getMany()

  const projectedHash = hashMeasureData(projectedData)
  const hashMatch = candidates.find((row) => hashMeasureData(row.data) === projectedHash)
  if (hashMatch != null) return hashMatch
  // Unique window row is identity even when projected data differs, so a
  // later KB import can adopt the Suno UUID and rank-merge. Two or more
  // unmatched rows in the window are ambiguous — do not guess.
  if (candidates.length === 1) return candidates[0]!

  void earSide
  return null
}

/** Same-content fallback (legacy 6h offset). Never identity for different blobs. */
export async function findContentDedupCandidateByHash(
  manager: EntityManager,
  orgId: number,
  patientId: number,
  typeCode: string,
  projectedData: Record<string, unknown>,
): Promise<CdrPatientMeasure | null> {
  const repo = manager.getRepository(CdrPatientMeasure)
  const candidates = await repo
    .createQueryBuilder('m')
    .where('m.org_id = :orgId', { orgId })
    .andWhere('m.patient_id = :patientId', { patientId })
    .andWhere('m.type_code = :typeCode', { typeCode })
    .andWhere('m.deactivated_at IS NULL')
    .getMany()

  const projectedHash = hashMeasureData(projectedData)
  for (const row of candidates) {
    if (hashMeasureData(row.data) === projectedHash) {
      return row
    }
  }
  return null
}

async function findDeviceForEnrichment(
  manager: EntityManager,
  orgId: number,
  patientId: number,
  enrichment: NoahDeviceEnrichment,
): Promise<CdrPatientDevice | null> {
  const repo = manager.getRepository(CdrPatientDevice)
  if (enrichment.serialNumber != null) {
    const bySerial = await repo.find({
      where: { orgId, patientId, serialNumber: enrichment.serialNumber },
    })
    if (bySerial.length === 1) return bySerial[0]!
    if (bySerial.length > 1 && enrichment.ear != null) {
      return bySerial.find((d) => d.ear === enrichment.ear) ?? bySerial[0]!
    }
    if (bySerial.length > 0) return bySerial[0]!
  }
  if (enrichment.ear != null && enrichment.model != null) {
    const byEar = await repo.find({ where: { orgId, patientId, ear: enrichment.ear } })
    const match = byEar.find((d) => modelsMatch(d.model, enrichment.model))
    if (match != null) return match
  }
  return null
}

type ResolvedMeasureProjection = NonNullable<MeasureProjectionResult>

/** Measure identity follows the patient row, then the org binding. */
export function measureLookupEhrSystem(
  patient: { ehrSystem: number | null },
  org: { ehrSystem: number | null },
): number {
  const code = patient.ehrSystem ?? org.ehrSystem
  if (code == null) {
    throw new Error('Patient and org are missing ehr_system')
  }
  return code
}

export async function upsertMeasureRow(params: {
  dataSource: DataSource
  manager: EntityManager
  org: Org
  run: CdrIngestionRun
  patient: CdrPatient
  measureResult: ResolvedMeasureProjection
  visits: CdrVisit[]
  devicesForMeasures: CdrPatientDevice[]
  auditSource: string
  clinicalSource: NoahClinicalActionSource
  /** ES harvest already committed the full action capture. */
  prewrittenCapture?: { captureId: string; wasNew: boolean }
  /**
   * Session the action was fetched under. When omitted, Suno's slim capture
   * `_session.session_id` is copied onto the column. ES passes the fetch session
   * and does not read it from the HIMSA body.
   */
  ehrSessionId?: string | null
  /**
   * Backfill writer only. Live harvest and the ES webhook omit this so a visit
   * that becomes resolvable later is still written onto an unchanged audiogram.
   */
  skipUnchangedAudg?: boolean
}): Promise<{ wasNew: boolean; applied: NoahMeasureMergeApplied }> {
  let captureId: string
  let wasNew: boolean
  if (params.prewrittenCapture != null) {
    captureId = params.prewrittenCapture.captureId
    wasNew = params.prewrittenCapture.wasNew
  } else {
    const hashed = hashSunoNoahActionV1Capture(params.measureResult.capture)
    const written = await upsertCdrSourceCapture(params.manager, {
      orgId: params.org.id,
      ehrSystem: params.org.ehrSystem!,
      ehrRecordKind: 'patient_measure',
      ehrRecordId: params.measureResult.partial.ehrId,
      payloadHash: hashed.hex,
      hashVersion: hashed.hashVersion,
      rawPayload: params.measureResult.capture,
      runId: params.run.id,
    })
    captureId = written.captureId
    wasNew = written.wasNew
  }

  const rawSession =
    params.ehrSessionId !== undefined
      ? params.ehrSessionId
      : noahSessionIdFromCapturePayload(params.measureResult.capture)
  const sessionId = rawSession?.trim().toLowerCase() || null
  const lookupEhrSystem = measureLookupEhrSystem(params.patient, params.org)
  const visit = resolveVisitForMeasure(params.measureResult.observedAt, params.visits)
  const device = resolveDeviceForMeasure({
    patientId: params.patient.id,
    observedAt: params.measureResult.observedAt,
    typeCode: params.measureResult.partial.typeCode,
    data: params.measureResult.partial.data,
    earSide: params.measureResult.earSide,
    devices: params.devicesForMeasures,
  })

  const measureRepo = params.manager.getRepository(CdrPatientMeasure)
  let existing = await measureRepo.findOne({
    where: {
      orgId: params.org.id,
      ehrSystem: lookupEhrSystem,
      ehrId: params.measureResult.partial.ehrId,
    },
  })

  if (existing != null && params.measureResult.partial.typeCode === 'AUDG') {
    const carried = carryForwardStoredHearingLevel(
      existing.data,
      params.measureResult.partial.data,
      getActiveAudgReferenceTable() != null,
    )
    params.measureResult.partial.data = carried.projected
  }

  if (
    params.skipUnchangedAudg === true &&
    existing != null &&
    params.measureResult.partial.typeCode === 'AUDG' &&
    audgDataBytesEqual(existing.data, params.measureResult.partial.data)
  ) {
    return { wasNew, applied: 'skip' }
  }

  const incomingMerge = {
    data: params.measureResult.partial.data,
    visitId: visit?.id ?? existing?.visitId ?? null,
    deviceId: device?.id ?? existing?.deviceId ?? null,
    observedAt: params.measureResult.partial.observedAt ?? params.measureResult.observedAt,
    ehrCreatedAt: params.measureResult.partial.ehrCreatedAt ?? null,
    ehrUpdatedAt: params.measureResult.partial.ehrUpdatedAt ?? null,
    sourceCaptureId: captureId,
    noahSource: params.clinicalSource,
  }

  if (existing != null) {
    const { row: merged, applied } = mergeNoahMeasureByRank({
      existing: {
        data: existing.data,
        visitId: existing.visitId,
        deviceId: existing.deviceId,
        observedAt: existing.observedAt,
        ehrCreatedAt: existing.ehrCreatedAt,
        ehrUpdatedAt: existing.ehrUpdatedAt,
        sourceCaptureId: existing.sourceCaptureId,
        noahSource: existing.noahSource,
        deactivatedAt: existing.deactivatedAt,
      },
      incoming: incomingMerge,
      incomingSource: params.clinicalSource,
      captureWasNew:
        params.clinicalSource === 'noah_es_api' ? existing.sourceCaptureId !== captureId : wasNew,
    })
    if (applied !== 'skip') {
      existing.data = merged.data
      existing.visitId = merged.visitId
      existing.deviceId = merged.deviceId
      existing.observedAt = merged.observedAt
      existing.ehrCreatedAt = merged.ehrCreatedAt
      existing.ehrUpdatedAt = merged.ehrUpdatedAt
      existing.sourceCaptureId = merged.sourceCaptureId
      existing.noahSource = merged.noahSource
      if (sessionId != null && (applied === 'full' || merged.sourceCaptureId === captureId)) {
        existing.ehrSessionId = sessionId
      }
      if (applied === 'full') {
        existing.classCode = params.measureResult.partial.classCode
        existing.typeCode = params.measureResult.partial.typeCode
        if (params.measureResult.partial.dataSchemaVersion != null) {
          existing.dataSchemaVersion = params.measureResult.partial.dataSchemaVersion
        }
      }
      await measureRepo.update(
        { id: existing.id },
        {
          data: existing.data as object,
          visitId: existing.visitId,
          deviceId: existing.deviceId,
          observedAt: existing.observedAt,
          ehrCreatedAt: existing.ehrCreatedAt,
          ehrUpdatedAt: existing.ehrUpdatedAt,
          sourceCaptureId: existing.sourceCaptureId,
          noahSource: existing.noahSource,
          ehrSessionId: existing.ehrSessionId,
          classCode: existing.classCode,
          typeCode: existing.typeCode,
          dataSchemaVersion: existing.dataSchemaVersion,
        },
      )
    }
    return { wasNew, applied }
  }

  existing = measureRepo.create({
    ...params.measureResult.partial,
    orgId: params.org.id,
    ehrSystem: lookupEhrSystem,
    patientId: params.patient.id,
    visitId: incomingMerge.visitId,
    deviceId: incomingMerge.deviceId,
    sourceCaptureId: captureId,
    noahSource: params.clinicalSource,
    ehrSessionId: sessionId,
  })
  await measureRepo.save(existing)
  if (wasNew && params.run.actorUserId != null) {
    const measureId = Number(existing.id)
    if (Number.isFinite(measureId)) {
      try {
        await appendAuditEvent(params.dataSource, {
          action: CDR_AUDIT_ACTIONS.patientMeasure.create,
          actorUserId: params.run.actorUserId,
          actorOrgId: params.org.id,
          effectiveOrgId: params.org.id,
          resourceType: 'cdr_patient_measure',
          resourceId: measureId,
          details: { ehrId: params.measureResult.partial.ehrId, source: params.auditSource },
          ipAddress: '127.0.0.1',
          requestPath: '/internal/cdr-noah-upsert',
          requestMethod: 'POST',
        })
      } catch (auditErr) {
        console.error('CDR patient measure audit log failed (measure still saved)', auditErr)
      }
    }
  }

  return { wasNew, applied: 'full' }
}

export async function upsertNoahClinicalAction(params: {
  dataSource: DataSource
  org: Org
  run: CdrIngestionRun
  patient: CdrPatient
  clinical: NoahClinicalAction
  scope: NoahClinicalUpsertScope
  visits: CdrVisit[]
  devicesForMeasures: CdrPatientDevice[]
  counters: NoahClinicalUpsertCounters
  auditSource?: string
  skipUnchangedAudg?: boolean
}): Promise<void> {
  const auditSource = params.auditSource ?? 'harvest'
  const route = routeNoahClinicalDataType(
    { dataType: params.clinical.dataType, typeOfData: params.clinical.typeOfData },
    params.clinical.actionDescription,
    params.clinical.normalized,
  )

  if (route.target === 'skip') return

  if (route.target === 'measure') {
    if (!params.scope.clinicalMeasures) return

    params.counters.seen++
    const measureResult = buildMeasureCaptureFromClinicalAction(params.clinical)
    if (measureResult == null) {
      params.counters.skipped++
      if (params.clinical.source === 'suno_api' && params.clinical.normalized == null) {
        params.counters.decodeFailures++
      }
      return
    }

    // Content dedup for KB export against existing Suno UUID rows
    if (params.clinical.source === 'noah_kb_export') {
      let candidate = await params.dataSource.transaction(async (manager) =>
        findContentDedupCandidate(
          manager,
          params.org.id,
          measureLookupEhrSystem(params.patient, params.org),
          params.patient.id,
          measureResult.partial.typeCode,
          measureResult.earSide,
          measureResult.observedAt,
          measureResult.partial.data,
        ),
      )

      if (candidate == null) {
        candidate = await params.dataSource.transaction(async (manager) =>
          findContentDedupCandidateByHash(
            manager,
            params.org.id,
            params.patient.id,
            measureResult.partial.typeCode,
            measureResult.partial.data,
          ),
        )
      }

      if (candidate != null) {
        if (measureResult.partial.typeCode === 'AUDG') {
          const carried = carryForwardStoredHearingLevel(
            candidate.data,
            measureResult.partial.data,
            getActiveAudgReferenceTable() != null,
          )
          measureResult.partial.data = carried.projected
        }
        const sameHash =
          hashMeasureData(candidate.data) === hashMeasureData(measureResult.partial.data)
        if (sameHash) {
          params.counters.contentDedupSkips++
          return
        }
        // Window identity, different content: adopt the Suno UUID; rank merge writes.
        measureResult.partial.ehrId = candidate.ehrId!
      }
    }

    try {
      const { applied } = await params.dataSource.transaction(async (manager) =>
        upsertMeasureRow({
          dataSource: params.dataSource,
          manager,
          org: params.org,
          run: params.run,
          patient: params.patient,
          measureResult,
          visits: params.visits,
          devicesForMeasures: params.devicesForMeasures,
          auditSource,
          clinicalSource: params.clinical.source,
          skipUnchangedAudg: params.skipUnchangedAudg === true,
        }),
      )
      if (applied !== 'skip') {
        params.counters.written++
        params.counters.measuresWritten++
      }
    } catch (err) {
      params.counters.skipped++
      console.error(
        `CDR NOAH measure upsert failed org=${params.org.id} patient=${params.patient.id} action=${measureResult.partial.ehrId}`,
        err,
      )
    }
    return
  }

  // device route
  if (!params.scope.fitgMeasures && !params.scope.deviceEnrichment) {
    if (route.target === 'device') {
      params.counters.actionsSkippedByScope.fitg++
      params.counters.actionsSkippedByScope.device++
    }
    return
  }

  params.counters.seen++

  const enrichmentResult = params.scope.deviceEnrichment
    ? buildNoahDeviceEnrichmentFromClinicalAction(params.clinical)
    : null
  const fittingResult = params.scope.fitgMeasures
    ? buildFittingMeasureFromClinicalAction(params.clinical)
    : null

  if (!params.scope.deviceEnrichment && fittingResult == null) {
    params.counters.actionsSkippedByScope.device++
  }
  if (!params.scope.fitgMeasures && enrichmentResult == null) {
    params.counters.actionsSkippedByScope.fitg++
  }

  const skipDevice =
    enrichmentResult == null ||
    (enrichmentResult.capture.sourceUsed === 'metadata_only' &&
      enrichmentResult.enrichment.model == null)

  if (skipDevice && fittingResult == null) {
    params.counters.skipped++
    return
  }

  try {
    await params.dataSource.transaction(async (manager) => {
      if (!skipDevice && enrichmentResult != null && params.scope.deviceEnrichment) {
        const { hex, hashVersion } = hashSunoNoahActionV1Capture(enrichmentResult.capture)
        const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
          orgId: params.org.id,
          ehrSystem: params.org.ehrSystem!,
          ehrRecordKind: 'patient_device',
          ehrRecordId: enrichmentResult.ehrId,
          payloadHash: hex,
          hashVersion,
          rawPayload: enrichmentResult.capture,
          runId: params.run.id,
        })

        let existing = await findDeviceForEnrichment(
          manager,
          params.org.id,
          params.patient.id,
          enrichmentResult.enrichment,
        )
        const deviceRepo = manager.getRepository(CdrPatientDevice)
        const partial = mergeNoahEnrichmentIntoDevice(
          existing != null
            ? {
                model: existing.model,
                serialNumber: existing.serialNumber,
                ear: existing.ear,
                observedAt: existing.observedAt,
                ehrId: existing.ehrId,
                typeCode: existing.typeCode,
                subtypeCode: existing.subtypeCode,
              }
            : {
                ehrId: enrichmentResult.enrichment.syntheticEhrId ?? enrichmentResult.ehrId,
              },
          enrichmentResult.enrichment,
          {
            defaultTypeCode:
              existing?.typeCode ?? inferNoahProductTypeCode(params.clinical.dataType ?? 0),
          },
        )

        if (existing != null) {
          Object.assign(existing, partial, { sourceCaptureId: captureId })
          await deviceRepo.save(existing)
        } else {
          const created = deviceRepo.create({
            orgId: params.org.id,
            ehrSystem: params.org.ehrSystem!,
            patientId: params.patient.id,
            sourceCaptureId: captureId,
            ...partial,
          })
          existing = await deviceRepo.save(created)
        }

        if (wasNew) {
          params.counters.written++
          params.counters.devicesEnriched++
        }
        params.counters.actionsSkippedByScope.device++
      }

      if (fittingResult != null && params.scope.fitgMeasures) {
        const { applied } = await upsertMeasureRow({
          dataSource: params.dataSource,
          manager,
          org: params.org,
          run: params.run,
          patient: params.patient,
          measureResult: fittingResult,
          visits: params.visits,
          devicesForMeasures: params.devicesForMeasures,
          auditSource,
          clinicalSource: params.clinical.source,
          skipUnchangedAudg: params.skipUnchangedAudg === true,
        })
        if (applied !== 'skip') {
          params.counters.written++
          params.counters.measuresWritten++
        }
      } else if (!params.scope.fitgMeasures) {
        params.counters.actionsSkippedByScope.fitg++
      }
    })
  } catch (err) {
    params.counters.skipped++
    console.error(
      `CDR NOAH device/fitting upsert failed org=${params.org.id} patient=${params.patient.id}`,
      err,
    )
  }
}

export function extractNoahPatientGuidFromSessions(sessions: unknown[]): string | null {
  for (const session of sessions) {
    const guid = extractNoahSessionPatientGuid(session)
    if (guid != null) return guid
  }
  return null
}

export async function stampPatientNoahGuidFromSessions(
  dataSource: DataSource,
  patient: CdrPatient,
  sessions: unknown[],
): Promise<boolean> {
  const guid = extractNoahPatientGuidFromSessions(sessions)
  if (guid == null) return false
  if (patient.noahPatientGuid != null) {
    return patient.noahPatientGuid.toLowerCase() === guid.toLowerCase()
  }
  const stamped = await stampNoahPatientGuid(dataSource, {
    orgId: patient.orgId,
    patientId: patient.id,
    guid,
  })
  if (stamped) patient.noahPatientGuid = guid.toLowerCase()
  return stamped
}
