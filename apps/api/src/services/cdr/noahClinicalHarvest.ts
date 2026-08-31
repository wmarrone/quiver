import type { DataSource } from 'typeorm'
import { LessThan, MoreThanOrEqual } from 'typeorm'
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
import { CdrVisit } from '../../entities/CdrVisit'
import type { Org } from '../../entities/Org'
import { getSunoNoahDecodeTimeoutMs } from '../../config/env'
import {
  emptyNoahClinicalUpsertCounters,
  scopeFromMeasuresOnly,
  stampPatientNoahGuidFromSessions,
  upsertNoahClinicalAction,
} from './noahClinicalUpsert'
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
}): Promise<{ stats: NoahClinicalPatientStats[]; decodeFailures: number }> {
  const stats: NoahClinicalPatientStats[] = []
  let totalDecodeFailures = 0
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

      await stampPatientNoahGuidFromSessions(params.dataSource, patient, sessions)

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
        const clinical = adaptSunoNoahAction(action, session, patient.ehrId, decodeTimeoutMs)
        if (clinical == null) continue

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
  onAbort?: () => void | Promise<void>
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
    await params.onAbort?.()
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
      onAbort: params.onAbort,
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
