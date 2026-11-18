import type { DataSource } from 'typeorm'
import { activePatientSql } from './activePatient'
import type { PatientMeasuresHarvestState } from '@quiver/types'
import { adaptSunoNoahAction } from '../../cdr/adapters/suno/noahClinicalAction'
import { isProjectableClinicalAction } from '../../cdr/adapters/suno/noahExportTypeMap'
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
import { buildMeasureCaptureFromClinicalAction } from '../../cdr/adapters/suno/sunoPatientMeasureProjections'
import { getActiveAudgReferenceTable } from '../../cdr/audiogram/splConversion/referenceTable'
import {
  carryForwardStoredHearingLevel,
  emptyNoahClinicalUpsertCounters,
  measureLookupEhrSystem,
  scopeFromMeasuresOnly,
  stampPatientNoahGuidFromSessions,
  upsertNoahClinicalAction,
} from './noahClinicalUpsert'
import {
  accountAudgPair,
  addAudgBackfillCounts,
  emptyAudgBackfillCounts,
  type AudgBackfillCounts,
} from './audgBackfillAccounting'
import { LostOrgIngestLeaseError } from './orgIngestLease'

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
  return isProjectableClinicalAction({
    dataType,
    typeOfData: null,
    normalized:
      isRecord(action) && isRecord(action.decoded_detail_data)
        ? (action.decoded_detail_data as Record<string, unknown>)
        : null,
    actionDescription: actionDescription(action),
  })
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
  /** Cooperative cancel — throw to stop the walk (lost-lease abort). */
  onAbort?: () => void | Promise<void>
  /**
   * Re-fetch and count. Do not stamp Noah GUIDs, upsert captures, or write measures.
   */
  dryRun?: boolean
  /**
   * Backfill only. A live harvest and the ES webhook leave this unset so a
   * later visit can still attach to a byte-identical audiogram.
   */
  skipUnchangedAudg?: boolean
}): Promise<{
  stats: NoahClinicalPatientStats[]
  decodeFailures: number
  audg: AudgBackfillCounts
}> {
  const stats: NoahClinicalPatientStats[] = []
  let totalDecodeFailures = 0
  const audg = emptyAudgBackfillCounts()
  const scope = scopeFromMeasuresOnly(params.measuresOnly)

  for (const patient of params.patients) {
    await params.onAbort?.()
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

    const upsertCounters = emptyNoahClinicalUpsertCounters()

    try {
      const { sessions, noahSessionsPatientEhrId } = await collectNoahSessionsForPatient(
        params.client,
        patient.ehrId,
      )
      patientStats.noahSessionsPatientEhrId = noahSessionsPatientEhrId
      patientStats.responseBytes = estimateNoahResponseBytes(sessions)
      patientStats.sessions = sessions.length

      if (!params.dryRun) {
        await stampPatientNoahGuidFromSessions(params.dataSource, patient, sessions)
      }

      console.info(
        `CDR NOAH harvest org=${params.org.id} patient=${patient.id} ` +
          `sessions=${sessions.length} responseBytes≈${patientStats.responseBytes}`,
      )

      const decodeTimeoutMs = decodeTimeoutForPatient(
        patientStats.responseBytes,
        getSunoNoahDecodeTimeoutMs(),
      )

      const flat = flattenNoahActions(sessions)
      patientStats.actionsSeen = flat.length
      const projectable = flat.filter(({ action }) => isProjectableAction(action))
      patientStats.actionsProjectable = projectable.length

      const visits = params.dryRun
        ? []
        : await params.dataSource.getRepository(CdrVisit).find({
            where: { orgId: params.org.id, patientId: patient.id },
          })

      const devicesForMeasures = params.dryRun
        ? []
        : await params.dataSource.getRepository(CdrPatientDevice).find({
            where: { orgId: params.org.id, patientId: patient.id },
          })

      for (const { action, session } of projectable) {
        const clinical = adaptSunoNoahAction(action, session, patient.ehrId, decodeTimeoutMs)
        if (clinical == null) continue

        const projected = buildMeasureCaptureFromClinicalAction(clinical)
        if (projected?.partial.typeCode === 'AUDG') {
          const stored = await params.dataSource.getRepository(CdrPatientMeasure).findOne({
            where: {
              orgId: params.org.id,
              ehrSystem: measureLookupEhrSystem(patient, params.org),
              ehrId: projected.partial.ehrId,
            },
          })
          const carried = carryForwardStoredHearingLevel(
            stored?.data,
            projected.partial.data,
            getActiveAudgReferenceTable() != null,
          )
          projected.partial.data = carried.projected
          addAudgBackfillCounts(
            audg,
            accountAudgPair(stored?.data, projected.partial.data, {
              held: carried.held,
              downgraded: carried.downgraded,
            }),
          )
        }

        if (params.dryRun) continue

        await upsertNoahClinicalAction({
          dataSource: params.dataSource,
          org: params.org,
          run: params.run,
          patient,
          clinical,
          scope,
          visits,
          devicesForMeasures,
          counters: upsertCounters,
          auditSource: 'harvest',
          skipUnchangedAudg: params.skipUnchangedAudg === true,
        })
      }

      params.counts.seen += upsertCounters.seen
      params.counts.written += upsertCounters.written
      params.counts.skipped += upsertCounters.skipped
      patientStats.skipped = upsertCounters.skipped
      patientStats.decodeFailures = upsertCounters.decodeFailures
      patientStats.measuresWritten = upsertCounters.measuresWritten
      patientStats.devicesEnriched = upsertCounters.devicesEnriched
      totalDecodeFailures += upsertCounters.decodeFailures
    } catch (e) {
      if (e instanceof LostOrgIngestLeaseError) throw e
      patientStats.status = 'failed'
      patientStats.error = e instanceof Error ? e.message : String(e)
    }

    console.info(
      `CDR NOAH harvest done org=${params.org.id} patient=${patient.id} ` +
        `sessions=${patientStats.sessions} actionsSeen=${patientStats.actionsSeen} ` +
        `projectable=${patientStats.actionsProjectable} measuresWritten=${patientStats.measuresWritten} ` +
        `skipped=${patientStats.skipped} decodeFailures=${patientStats.decodeFailures} status=${patientStats.status}` +
        (patientStats.error != null ? ` error=${patientStats.error}` : ''),
    )
    stats.push(patientStats)
  }

  return { stats, decodeFailures: totalDecodeFailures, audg }
}

export const PATIENT_MEASURE_PATIENTS_CAP = 50

export function capPatientMeasurePatientsForSummary<T>(stats: readonly T[]): {
  patients: T[]
  omitted: number
} {
  if (stats.length <= PATIENT_MEASURE_PATIENTS_CAP) {
    return { patients: [...stats], omitted: 0 }
  }
  return {
    patients: stats.slice(0, PATIENT_MEASURE_PATIENTS_CAP),
    omitted: stats.length - PATIENT_MEASURE_PATIENTS_CAP,
  }
}

/** Sibling `truncated` / `omitted` on errors_summary; array stays an array. */
export function patientMeasurePatientsSummaryFields(stats: readonly NoahClinicalPatientStats[]): {
  patient_measure_patients?: NoahClinicalPatientStats[]
  truncated?: true
  omitted?: number
} {
  const capped = capPatientMeasurePatientsForSummary(stats)
  return {
    ...(capped.patients.length > 0 ? { patient_measure_patients: capped.patients } : {}),
    ...(capped.omitted > 0 ? { truncated: true as const, omitted: capped.omitted } : {}),
  }
}

function patientEhrIdFromListPayload(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  if (typeof payload.id === 'number' || typeof payload.id === 'string') {
    return String(payload.id)
  }
  return null
}

/** Pages `has_noah_data=true`. A 503 here fails the backfill. */
export async function collectHasNoahDataPatientEhrIds(client: SunoClient): Promise<Set<string>> {
  const ids = new Set<string>()
  for await (const payload of client.listPatients({ hasNoahData: true })) {
    const id = patientEhrIdFromListPayload(payload)
    if (id != null) ids.add(id)
  }
  return ids
}

export async function loadNoahEligibleLocalPatients(
  dataSource: DataSource,
  orgId: number,
  noahEhrIds: ReadonlySet<string>,
): Promise<CdrPatient[]> {
  if (noahEhrIds.size === 0) return []
  return dataSource
    .getRepository(CdrPatient)
    .createQueryBuilder('patient')
    .where('patient.orgId = :orgId', { orgId })
    .andWhere('patient.ehrId IN (:...ehrIds)', { ehrIds: [...noahEhrIds] })
    .andWhere(activePatientSql('patient'))
    .orderBy('patient.id', 'ASC')
    .getMany()
}

/**
 * Batch the filtered (has_noah_data ∩ local) list. `nextPatientId` wraps on
 * this set, not on all `cdr_patient` rows.
 */
export function selectNoahClinicalPatientBatch(
  eligible: readonly CdrPatient[],
  state: PatientMeasuresHarvestState | undefined,
  batchSize: number,
): { patients: CdrPatient[]; nextState: PatientMeasuresHarvestState } {
  const startId = state?.nextPatientId ?? 0
  const startIdx = startId > 0 ? eligible.findIndex((p) => p.id >= startId) : 0
  if (eligible.length === 0 || startIdx < 0 || startIdx >= eligible.length) {
    return {
      patients: [],
      nextState: {
        nextPatientId: null,
        fullPassCompletedAt: new Date().toISOString(),
        lastSessionDateByPatientEhrId: state?.lastSessionDateByPatientEhrId,
      },
    }
  }
  const patients = eligible.slice(startIdx, startIdx + batchSize)
  const nextIdx = startIdx + patients.length
  const wrapped = nextIdx >= eligible.length
  return {
    patients,
    nextState: {
      nextPatientId: wrapped ? null : eligible[nextIdx]!.id,
      fullPassCompletedAt: wrapped
        ? new Date().toISOString()
        : (state?.fullPassCompletedAt ?? null),
      lastSessionDateByPatientEhrId: state?.lastSessionDateByPatientEhrId,
    },
  }
}

export type NoahSelectBatchFn = (
  dataSource: DataSource,
  orgId: number,
  state: PatientMeasuresHarvestState | undefined,
  batchSize: number,
) => Promise<{ patients: CdrPatient[]; nextState: PatientMeasuresHarvestState }>

export type NoahClinicalBackfillResult = {
  stats: NoahClinicalPatientStats[]
  nextState: PatientMeasuresHarvestState
  patientsProcessed: number
  batchCount: number
  decodeFailures: number
  audg: AudgBackfillCounts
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
  selectBatch?: NoahSelectBatchFn
  harvestBatch?: typeof harvestNoahClinicalBatch
  onAbort?: () => void | Promise<void>
  dryRun?: boolean
  skipUnchangedAudg?: boolean
}): Promise<NoahClinicalBackfillResult> {
  const harvestBatch = params.harvestBatch ?? harvestNoahClinicalBatch
  let selectBatch = params.selectBatch
  if (selectBatch == null) {
    const noahEhrIds = await collectHasNoahDataPatientEhrIds(params.client)
    const eligible = await loadNoahEligibleLocalPatients(
      params.dataSource,
      params.org.id,
      noahEhrIds,
    )
    selectBatch = async (_ds, _orgId, state, batchSize) =>
      selectNoahClinicalPatientBatch(eligible, state, batchSize)
  }
  const allStats: NoahClinicalPatientStats[] = []
  let state: PatientMeasuresHarvestState = params.initialState ?? {
    nextPatientId: null,
    fullPassCompletedAt: null,
  }
  let batchCount = 0
  let patientsProcessed = 0
  let totalDecodeFailures = 0
  const audg = emptyAudgBackfillCounts()

  while (true) {
    await params.onAbort?.()
    const batch = await selectBatch(params.dataSource, params.org.id, state, params.batchSize)
    if (batch.patients.length === 0) {
      return {
        stats: allStats,
        nextState: batch.nextState,
        patientsProcessed,
        batchCount,
        decodeFailures: totalDecodeFailures,
        audg,
      }
    }

    batchCount++
    const batchResult = await harvestBatch({
      dataSource: params.dataSource,
      org: params.org,
      run: params.run,
      client: params.client,
      patients: batch.patients,
      counts: params.counts,
      actorUserId: params.actorUserId,
      onAbort: params.onAbort,
      dryRun: params.dryRun,
      skipUnchangedAudg: params.skipUnchangedAudg,
    })
    allStats.push(...batchResult.stats)
    if (batchResult.audg != null) addAudgBackfillCounts(audg, batchResult.audg)
    patientsProcessed += batch.patients.length
    totalDecodeFailures += batchResult.decodeFailures
    state = batch.nextState

    if (state.nextPatientId == null) break
  }

  return {
    stats: allStats,
    nextState: state,
    patientsProcessed,
    batchCount,
    decodeFailures: totalDecodeFailures,
    audg,
  }
}
