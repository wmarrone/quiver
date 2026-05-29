import type { DataSource } from 'typeorm'
import { LessThan, MoreThanOrEqual } from 'typeorm'
import type { PatientMeasuresHarvestState } from '@quiver/types'
import {
  buildNoahDeviceEnrichmentFromAction,
  mergeNoahEnrichmentIntoDevice,
  modelsMatch,
  type NoahDeviceEnrichment,
} from '../../cdr/adapters/suno/sunoNoahDeviceEnrichment'
import { hashSunoNoahActionV1Capture } from '../../cdr/adapters/suno/sunoNoahActionHashRecipe'
import { buildFittingMeasureFromNoahAction } from '../../cdr/adapters/suno/sunoFittingMeasureProjections'
import { buildMeasureCaptureFromNoahAction } from '../../cdr/adapters/suno/sunoPatientMeasureProjections'
import { routeSunoNoahDataType } from '../../cdr/adapters/suno/sunoNoahDataTypeMap'
import {
  extractSunoNoahActionDate,
  extractSunoNoahDataType,
} from '../../cdr/adapters/suno/sunoNoahXmlDecode'
import { isRecord } from '../../cdr/adapters/suno/guards'
import type { SunoClient } from '../../cdr/adapters/suno/SunoClient'
import { collectNoahSessionsForPatient } from '../../cdr/adapters/suno/sunoNoahPatientId'
import type { CdrIngestionRun } from '../../entities/CdrIngestionRun'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrPatientDevice } from '../../entities/CdrPatientDevice'
import { CdrPatientMeasure } from '../../entities/CdrPatientMeasure'
import { CdrVisit } from '../../entities/CdrVisit'
import type { Org } from '../../entities/Org'
import { getSunoNoahDecodeTimeoutMs } from '../../config/env'
import { upsertCdrSourceCapture } from './CdrCaptureUpsert'
import { resolveDeviceForMeasure } from './resolveDeviceForMeasure'
import { resolveVisitForMeasure } from './resolveVisitForMeasure'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { appendAuditEvent } from '../audit/AuditLogWriter'

export type NoahClinicalPatientStats = {
  patientEhrId: string
  /** Patient id passed to `GET /v1/patients/{id}/noah-sessions/` (normally equals `patientEhrId`). */
  noahSessionsPatientEhrId: string
  responseBytes: number
  sessions: number
  actionsSeen: number
  actionsProjectable: number
  measuresWritten: number
  devicesEnriched: number
  skipped: number
  decodeFailures: number
  status: 'ok' | 'failed'
  error?: string
}

type FlatNoahAction = {
  action: unknown
  session: unknown
}

export function flattenNoahActions(sessions: unknown[]): FlatNoahAction[] {
  const out: FlatNoahAction[] = []
  for (const session of sessions) {
    if (!isRecord(session)) continue
    const actions = session.noah_actions ?? session.noahActions
    if (!Array.isArray(actions)) continue
    for (const action of actions) {
      out.push({ action, session })
    }
  }
  out.sort((a, b) => {
    const da = extractSunoNoahActionDate(a.action)?.getTime() ?? 0
    const db = extractSunoNoahActionDate(b.action)?.getTime() ?? 0
    return da - db
  })
  return out
}

/** Rough size hint for decode timeouts — avoids JSON.stringify on multi‑MB sessions. */
export function estimateNoahResponseBytes(sessions: unknown[]): number {
  let bytes = 0
  for (const session of sessions) {
    if (!isRecord(session)) continue
    const actions = session.noah_actions ?? session.noahActions
    const actionCount = Array.isArray(actions) ? actions.length : 0
    bytes += 2_000 + actionCount * 80_000
  }
  return bytes
}

function decodeTimeoutForPatient(responseBytes: number, baseTimeoutMs: number): number {
  if (responseBytes > 5_000_000) return Math.max(baseTimeoutMs, 30_000)
  if (responseBytes > 1_000_000) return Math.max(baseTimeoutMs, 15_000)
  return baseTimeoutMs
}

function actionDescription(action: unknown): string | null {
  return isRecord(action) && typeof action.action_description === 'string'
    ? action.action_description
    : null
}

function isProjectableAction(action: unknown): boolean {
  const dataType = extractSunoNoahDataType(action)
  if (dataType == null) return false
  return routeSunoNoahDataType(dataType, actionDescription(action)).target !== 'skip'
}

async function findDeviceForEnrichment(
  manager: DataSource['manager'],
  orgId: number,
  patientId: number,
  enrichment: NoahDeviceEnrichment,
): Promise<CdrPatientDevice | null> {
  const repo = manager.getRepository(CdrPatientDevice)
  if (enrichment.serialNumber != null) {
    const bySerial = await repo.find({
      where: {
        orgId,
        patientId,
        serialNumber: enrichment.serialNumber,
      },
    })
    if (bySerial.length === 1) return bySerial[0]!
    if (bySerial.length > 1 && enrichment.ear != null) {
      return bySerial.find((d) => d.ear === enrichment.ear) ?? bySerial[0]!
    }
    if (bySerial.length > 0) return bySerial[0]!
  }
  if (enrichment.ear != null && enrichment.model != null) {
    const byEar = await repo.find({
      where: { orgId, patientId, ear: enrichment.ear },
    })
    const match = byEar.find((d) => modelsMatch(d.model, enrichment.model))
    if (match != null) return match
  }
  return null
}

export async function harvestNoahClinicalBatch(params: {
  dataSource: DataSource
  org: Org
  run: CdrIngestionRun
  client: SunoClient
  patients: CdrPatient[]
  counts: { seen: number; written: number; skipped: number }
  actorUserId: number | null
  /** Per-patient "Sync from EHR" on measures — skip slow NOAH device enrichment. */
  measuresOnly?: boolean
}): Promise<{ stats: NoahClinicalPatientStats[]; decodeFailures: number }> {
  const stats: NoahClinicalPatientStats[] = []
  let totalDecodeFailures = 0

  for (const patient of params.patients) {
    if (patient.ehrId == null) {
      params.counts.skipped++
      continue
    }

    const patientStats: NoahClinicalPatientStats = {
      patientEhrId: patient.ehrId,
      noahSessionsPatientEhrId: patient.ehrId,
      responseBytes: 0,
      sessions: 0,
      actionsSeen: 0,
      actionsProjectable: 0,
      measuresWritten: 0,
      devicesEnriched: 0,
      skipped: 0,
      decodeFailures: 0,
      status: 'ok',
    }

    try {
      const { sessions, noahSessionsPatientEhrId } = await collectNoahSessionsForPatient(
        params.client,
        patient.ehrId,
      )
      patientStats.noahSessionsPatientEhrId = noahSessionsPatientEhrId
      patientStats.responseBytes = estimateNoahResponseBytes(sessions)
      patientStats.sessions = sessions.length
      console.info(
        `CDR NOAH harvest org=${params.org.id} patient=${patient.id} ehrId=${patient.ehrId} ` +
          `noahSessionsPatientEhrId=${noahSessionsPatientEhrId} sessions=${sessions.length} ` +
          `responseBytes≈${patientStats.responseBytes}`,
      )

      const decodeTimeoutMs = decodeTimeoutForPatient(
        patientStats.responseBytes,
        getSunoNoahDecodeTimeoutMs(),
      )

      const flat = flattenNoahActions(sessions)
      patientStats.actionsSeen = flat.length
      const projectable = flat.filter(({ action }) => isProjectableAction(action))
      patientStats.actionsProjectable = projectable.length

      const visits = await params.dataSource.getRepository(CdrVisit).find({
        where: { orgId: params.org.id, patientId: patient.id },
      })

      const devicesForMeasures = await params.dataSource.getRepository(CdrPatientDevice).find({
        where: { orgId: params.org.id, patientId: patient.id },
      })

      for (const { action, session } of projectable) {
        const dataType = extractSunoNoahDataType(action)
        if (dataType == null) continue
        if (routeSunoNoahDataType(dataType, actionDescription(action)).target !== 'measure')
          continue

        params.counts.seen++
        const measureResult = buildMeasureCaptureFromNoahAction(
          action,
          session,
          patient.ehrId,
          decodeTimeoutMs,
        )
        if (measureResult == null) {
          params.counts.skipped++
          patientStats.skipped++
          if (isRecord(action) && action.decoded_detail_data == null) {
            patientStats.decodeFailures++
            totalDecodeFailures++
          }
          continue
        }

        const { hex, hashVersion } = hashSunoNoahActionV1Capture(measureResult.capture)
        try {
          await params.dataSource.transaction(async (manager) => {
            const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
              orgId: params.org.id,
              ehrSystem: params.org.ehrSystem!,
              ehrRecordKind: 'patient_measure',
              ehrRecordId: measureResult.partial.ehrId,
              payloadHash: hex,
              hashVersion,
              rawPayload: measureResult.capture,
              runId: params.run.id,
            })

            const visit = resolveVisitForMeasure(measureResult.observedAt, visits)
            const device = resolveDeviceForMeasure({
              patientId: patient.id,
              observedAt: measureResult.observedAt,
              typeCode: measureResult.partial.typeCode,
              data: measureResult.partial.data,
              earSide: measureResult.earSide,
              devices: devicesForMeasures,
            })

            const measureRepo = manager.getRepository(CdrPatientMeasure)
            let existing = await measureRepo.findOne({
              where: {
                orgId: params.org.id,
                ehrSystem: params.org.ehrSystem!,
                ehrId: measureResult.partial.ehrId,
              },
            })

            const row = {
              ...measureResult.partial,
              orgId: params.org.id,
              ehrSystem: params.org.ehrSystem!,
              patientId: patient.id,
              visitId: visit?.id ?? null,
              deviceId: device?.id ?? null,
              sourceCaptureId: captureId,
            }

            if (existing != null) {
              Object.assign(existing, row)
              await measureRepo.save(existing)
            } else {
              existing = measureRepo.create(row)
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
                      details: { ehrId: measureResult.partial.ehrId, source: 'harvest' },
                      ipAddress: '127.0.0.1',
                      requestPath: '/internal/cdr-harvest',
                      requestMethod: 'POST',
                    })
                  } catch (auditErr) {
                    console.error(
                      'CDR patient measure audit log failed (measure still saved)',
                      auditErr,
                    )
                  }
                }
              }
            }

            if (wasNew) {
              params.counts.written++
              patientStats.measuresWritten++
            }
          })
        } catch (measureErr) {
          params.counts.skipped++
          patientStats.skipped++
          console.error(
            `CDR NOAH measure upsert failed org=${params.org.id} patient=${patient.id} action=${measureResult.partial.ehrId}`,
            measureErr,
          )
        }
      }

      if (!params.measuresOnly) {
        for (const { action, session } of projectable) {
          const dataType = extractSunoNoahDataType(action)
          if (dataType == null) continue
          const desc = actionDescription(action)
          if (routeSunoNoahDataType(dataType, desc).target !== 'device') continue

          params.counts.seen++
          const enrichmentResult = buildNoahDeviceEnrichmentFromAction(
            action,
            session,
            patient.ehrId,
            decodeTimeoutMs,
          )
          const fittingResult = buildFittingMeasureFromNoahAction(
            action,
            session,
            patient.ehrId,
            decodeTimeoutMs,
          )

          const skipDevice =
            enrichmentResult == null ||
            (enrichmentResult.capture.sourceUsed === 'metadata_only' &&
              enrichmentResult.enrichment.model == null)

          if (skipDevice && fittingResult == null) {
            params.counts.skipped++
            patientStats.skipped++
            continue
          }

          try {
            await params.dataSource.transaction(async (manager) => {
              if (!skipDevice && enrichmentResult != null) {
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
                  patient.id,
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
                      }
                    : {
                        ehrId: enrichmentResult.enrichment.syntheticEhrId ?? enrichmentResult.ehrId,
                      },
                  enrichmentResult.enrichment,
                )

                if (existing != null) {
                  Object.assign(existing, partial, {
                    sourceCaptureId: captureId,
                  })
                  await deviceRepo.save(existing)
                } else {
                  const created = deviceRepo.create({
                    orgId: params.org.id,
                    ehrSystem: params.org.ehrSystem!,
                    patientId: patient.id,
                    sourceCaptureId: captureId,
                    ...partial,
                  })
                  existing = await deviceRepo.save(created)
                }

                if (wasNew) {
                  params.counts.written++
                  patientStats.devicesEnriched++
                }
              }

              if (fittingResult != null) {
                const { hex, hashVersion } = hashSunoNoahActionV1Capture(fittingResult.capture)
                const { captureId, wasNew } = await upsertCdrSourceCapture(manager, {
                  orgId: params.org.id,
                  ehrSystem: params.org.ehrSystem!,
                  ehrRecordKind: 'patient_measure',
                  ehrRecordId: fittingResult.partial.ehrId,
                  payloadHash: hex,
                  hashVersion,
                  rawPayload: fittingResult.capture,
                  runId: params.run.id,
                })

                const visit = resolveVisitForMeasure(fittingResult.observedAt, visits)
                const device = resolveDeviceForMeasure({
                  patientId: patient.id,
                  observedAt: fittingResult.observedAt,
                  typeCode: fittingResult.partial.typeCode,
                  data: fittingResult.partial.data,
                  earSide: fittingResult.earSide,
                  devices: devicesForMeasures,
                })

                const measureRepo = manager.getRepository(CdrPatientMeasure)
                let existingMeasure = await measureRepo.findOne({
                  where: {
                    orgId: params.org.id,
                    ehrSystem: params.org.ehrSystem!,
                    ehrId: fittingResult.partial.ehrId,
                  },
                })

                const measureRow = {
                  ...fittingResult.partial,
                  orgId: params.org.id,
                  ehrSystem: params.org.ehrSystem!,
                  patientId: patient.id,
                  visitId: visit?.id ?? null,
                  deviceId: device?.id ?? null,
                  sourceCaptureId: captureId,
                }

                if (existingMeasure != null) {
                  Object.assign(existingMeasure, measureRow)
                  await measureRepo.save(existingMeasure)
                } else {
                  existingMeasure = measureRepo.create(measureRow)
                  await measureRepo.save(existingMeasure)
                }

                if (wasNew) {
                  params.counts.written++
                  patientStats.measuresWritten++
                }
              }
            })
          } catch (deviceErr) {
            params.counts.skipped++
            patientStats.skipped++
            console.error(
              `CDR NOAH device/fitting harvest failed org=${params.org.id} patient=${patient.id}`,
              deviceErr,
            )
          }
        }
      }
    } catch (e) {
      patientStats.status = 'failed'
      patientStats.error = e instanceof Error ? e.message : String(e)
    }

    console.info(
      `CDR NOAH harvest done org=${params.org.id} patientEhrId=${patientStats.patientEhrId} ` +
        `sessions=${patientStats.sessions} actionsSeen=${patientStats.actionsSeen} ` +
        `projectable=${patientStats.actionsProjectable} measuresWritten=${patientStats.measuresWritten} ` +
        `skipped=${patientStats.skipped} decodeFailures=${patientStats.decodeFailures} status=${patientStats.status}` +
        (patientStats.error != null ? ` error=${patientStats.error}` : ''),
    )
    stats.push(patientStats)
  }

  return { stats, decodeFailures: totalDecodeFailures }
}

export async function selectNoahClinicalPatientBatch(
  dataSource: DataSource,
  orgId: number,
  state: PatientMeasuresHarvestState | undefined,
  batchSize: number,
): Promise<{ patients: CdrPatient[]; nextState: PatientMeasuresHarvestState }> {
  const repo = dataSource.getRepository(CdrPatient)
  const startId = state?.nextPatientId ?? 0

  let patients = await repo.find({
    where: startId > 0 ? { orgId, id: MoreThanOrEqual(startId) } : { orgId },
    order: { id: 'ASC' },
    take: batchSize,
  })

  if (patients.length < batchSize && startId > 0) {
    const head = await repo.find({
      where: { orgId, id: LessThan(startId) },
      order: { id: 'ASC' },
      take: batchSize - patients.length,
    })
    patients = [...patients, ...head]
  }

  if (patients.length === 0) {
    return {
      patients: [],
      nextState: {
        nextPatientId: null,
        fullPassCompletedAt: new Date().toISOString(),
      },
    }
  }

  const maxPatient = await repo.findOne({ where: { orgId }, order: { id: 'DESC' } })
  const lastProcessed = patients[patients.length - 1]!.id
  const nextStart = lastProcessed + 1
  const wrapped = maxPatient == null || nextStart > maxPatient.id

  return {
    patients,
    nextState: {
      nextPatientId: wrapped ? null : nextStart,
      fullPassCompletedAt: wrapped
        ? new Date().toISOString()
        : (state?.fullPassCompletedAt ?? null),
      lastSessionDateByPatientEhrId: state?.lastSessionDateByPatientEhrId,
    },
  }
}

export type NoahClinicalBackfillResult = {
  stats: NoahClinicalPatientStats[]
  nextState: PatientMeasuresHarvestState
  patientsProcessed: number
  batchCount: number
  decodeFailures: number
}

/** Process every patient in the org, batching to bound memory per patient. */
export async function harvestAllNoahClinicalPatients(params: {
  dataSource: DataSource
  org: Org
  run: CdrIngestionRun
  client: SunoClient
  counts: { seen: number; written: number; skipped: number }
  actorUserId: number | null
  batchSize: number
  initialState?: PatientMeasuresHarvestState
  selectBatch?: typeof selectNoahClinicalPatientBatch
  harvestBatch?: typeof harvestNoahClinicalBatch
}): Promise<NoahClinicalBackfillResult> {
  const selectBatch = params.selectBatch ?? selectNoahClinicalPatientBatch
  const harvestBatch = params.harvestBatch ?? harvestNoahClinicalBatch
  const allStats: NoahClinicalPatientStats[] = []
  let state: PatientMeasuresHarvestState = params.initialState ?? {
    nextPatientId: null,
    fullPassCompletedAt: null,
  }
  let batchCount = 0
  let patientsProcessed = 0
  let totalDecodeFailures = 0

  while (true) {
    const batch = await selectBatch(params.dataSource, params.org.id, state, params.batchSize)
    if (batch.patients.length === 0) {
      return {
        stats: allStats,
        nextState: state,
        patientsProcessed,
        batchCount,
        decodeFailures: totalDecodeFailures,
      }
    }

    batchCount++
    const { stats, decodeFailures } = await harvestBatch({
      dataSource: params.dataSource,
      org: params.org,
      run: params.run,
      client: params.client,
      patients: batch.patients,
      counts: params.counts,
      actorUserId: params.actorUserId,
    })
    allStats.push(...stats)
    patientsProcessed += batch.patients.length
    totalDecodeFailures += decodeFailures
    state = batch.nextState

    if (state.nextPatientId == null) break
  }

  return {
    stats: allStats,
    nextState: state,
    patientsProcessed,
    batchCount,
    decodeFailures: totalDecodeFailures,
  }
}
