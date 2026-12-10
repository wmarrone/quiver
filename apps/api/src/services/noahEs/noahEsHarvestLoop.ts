import {
  emptyParseRejectedCounts,
  type NoahEsHarvestStopReason,
  type NoahParseRejectionReason,
} from '@quiver/types'
import { NoahEsClientCredentialsRejected, NoahEsUpstreamError } from './NoahEsApiClient'
import { readNoahEsDataTypeCode, readNoahEsGuid } from './noahEsHarvestHttp'
import { readNoahEsPatientGuid } from './noahEsPatientRead'

export const NOAH_ES_CONSECUTIVE_FAILURE_CAP = 5

export type NoahEsHarvestCounts = {
  patientsSeen: number
  patientsMatchedByGuid: number
  patientsMatchedByPatientNo: number
  patientsMatchedByName: number
  patientsCreated: number
  patientsCreatedWithoutBirthDate: number
  patientsAmbiguous: number
  patientsFailed: number
  actionsSeen: number
  actionsCaptured: number
  measuresWritten: number
  measuresFailed: number
  actionsCaptureOnly: number
  actionsSkippedDenied: number
  actionsForbidden: number
  actionsFailed: number
  fieldsOmitted: Record<string, number>
  parseRejected: Record<NoahParseRejectionReason, number>
  demographicFieldsSkipped: number
  actionIdMissing: boolean
  sessionIdMissing: boolean
  credentialsRejected: boolean
  stopReason: NoahEsHarvestStopReason | null
}

export type NoahEsActionWrite = 'measure' | 'capture_only' | 'measure_failed' | 'failed'

export function emptyNoahEsHarvestCounts(): NoahEsHarvestCounts {
  return {
    patientsSeen: 0,
    patientsMatchedByGuid: 0,
    patientsMatchedByPatientNo: 0,
    patientsMatchedByName: 0,
    patientsCreated: 0,
    patientsCreatedWithoutBirthDate: 0,
    patientsAmbiguous: 0,
    patientsFailed: 0,
    actionsSeen: 0,
    actionsCaptured: 0,
    measuresWritten: 0,
    measuresFailed: 0,
    actionsCaptureOnly: 0,
    actionsSkippedDenied: 0,
    actionsForbidden: 0,
    actionsFailed: 0,
    fieldsOmitted: {},
    parseRejected: emptyParseRejectedCounts(),
    demographicFieldsSkipped: 0,
    actionIdMissing: false,
    sessionIdMissing: false,
    credentialsRejected: false,
    stopReason: null,
  }
}

export type NoahEsPatientHandling =
  | {
      kind: 'actions'
      match: 'guid' | 'patient_no' | 'name' | 'created' | 'created_without_birth_date'
    }
  | { kind: 'ambiguous' }
  | { kind: 'guid_reuse' }
  /** The chart was over the whole-capture cap and no patient exists to attach it to. */
  | { kind: 'refused' }
  | { kind: 'failed' }

export type NoahEsResourcePage =
  | { kind: 'ok'; items: unknown[] }
  | { kind: 'forbidden' }
  | { kind: 'failed' }

export type NoahEsBackfillStatus = 'succeeded' | 'partial' | 'failed'

/**
 * Page patients until a short page or a page adds no new ids.
 * Session and action pages stop on an empty page or a page with no new ids,
 * because HIMSA may return fewer sessions than `take` while more exist.
 */
export async function runNoahEsBackfill(opts: {
  pageSize: number
  runSlug: string
  grantedDataTypes: ReadonlySet<number>
  idempotencyKey: (skip: number) => string
  searchPatients: (skip: number, idempotencyKey: string) => Promise<unknown[]>
  listSessions: (patientId: string, skip: number) => Promise<NoahEsResourcePage>
  listActions: (patientId: string, sessionId: string, skip: number) => Promise<NoahEsResourcePage>
  getAction: (
    patientId: string,
    sessionId: string,
    actionId: string,
    dataTypeCode?: number,
  ) => Promise<{ kind: 'ok'; body: unknown } | { kind: 'forbidden' } | { kind: 'failed' }>
  onPatient: (chart: unknown) => Promise<NoahEsPatientHandling>
  onAction: (
    patientId: string,
    actionId: string,
    body: unknown,
    sessionId: string,
  ) => Promise<NoahEsActionWrite>
  throwIfAborted: () => void
  heartbeat: () => Promise<void>
  counts?: NoahEsHarvestCounts
}): Promise<{ status: NoahEsBackfillStatus; counts: NoahEsHarvestCounts }> {
  const counts = opts.counts ?? emptyNoahEsHarvestCounts()
  const seenPatients = new Set<string>()
  let skip = 0
  let streak = 0
  let stopActionGets = false

  try {
    for (;;) {
      opts.throwIfAborted()
      const idempotencyKey = opts.idempotencyKey(skip)
      let page: unknown[]
      try {
        page = await opts.searchPatients(skip, idempotencyKey)
      } catch (err) {
        if (err instanceof NoahEsClientCredentialsRejected) {
          counts.credentialsRejected = true
          counts.stopReason = 'credentials_rejected'
        } else {
          counts.stopReason = 'list_failed'
        }
        return { status: 'failed', counts }
      }

      const fresh: Array<{ id: string; chart: unknown }> = []
      for (const chart of page) {
        const id = readNoahEsPatientGuid(chart)
        if (id == null) {
          counts.patientsSeen++
          counts.patientsFailed++
          streak++
          if (streak >= NOAH_ES_CONSECUTIVE_FAILURE_CAP) {
            return finish(counts, true)
          }
          continue
        }
        if (seenPatients.has(id)) continue
        seenPatients.add(id)
        fresh.push({ id, chart })
      }
      if (fresh.length === 0 && page.every((chart) => readNoahEsPatientGuid(chart) != null)) {
        break
      }
      if (fresh.length === 0) {
        if (streak >= NOAH_ES_CONSECUTIVE_FAILURE_CAP) {
          return finish(counts, true)
        }
        if (page.length < opts.pageSize) break
        skip += page.length
        continue
      }

      for (const patient of fresh) {
        opts.throwIfAborted()
        counts.patientsSeen++
        const handling = await opts.onPatient(patient.chart)
        const chartRead = handling.kind !== 'failed'
        let actionListRead = false
        let actionListBlocked = false
        let actionListFailed = false

        if (
          handling.kind === 'ambiguous' ||
          handling.kind === 'guid_reuse' ||
          handling.kind === 'refused'
        ) {
          noteMatch(counts, handling)
        } else if (handling.kind === 'actions') {
          noteMatch(counts, handling)
          if (!stopActionGets) {
            const sessions = await collectPages(
              (pageSkip) => opts.listSessions(patient.id, pageSkip),
              ['sessionId', 'SessionId'],
            )
            if (sessions.kind === 'failed') {
              actionListFailed = true
            } else if (sessions.kind === 'forbidden') {
              actionListBlocked = true
              counts.actionsForbidden++
            } else {
              if (sessions.missingId) {
                counts.sessionIdMissing = true
                counts.actionIdMissing = true
                stopActionGets = true
              } else if (sessions.ids.length === 0) {
                actionListRead = true
              }
              for (const sessionId of sessions.ids) {
                if (stopActionGets) break
                const actions = await collectPages(
                  (pageSkip) => opts.listActions(patient.id, sessionId, pageSkip),
                  ['actionId', 'ActionId'],
                )
                if (actions.kind === 'failed') {
                  actionListFailed = true
                  continue
                }
                if (actions.kind === 'forbidden') {
                  actionListBlocked = true
                  counts.actionsForbidden++
                  continue
                }
                if (actions.missingId) {
                  counts.actionIdMissing = true
                  stopActionGets = true
                } else {
                  actionListRead = true
                }
                for (const action of actions.items) {
                  counts.actionsSeen++
                  const actionId = readNoahEsGuid(action, ['actionId', 'ActionId'])
                  if (actionId == null) continue
                  const dataType = readNoahEsDataTypeCode(action)
                  if (dataType == null || !opts.grantedDataTypes.has(dataType)) {
                    counts.actionsSkippedDenied++
                    continue
                  }
                  const loaded = await opts.getAction(patient.id, sessionId, actionId, dataType)
                  if (loaded.kind === 'forbidden') {
                    counts.actionsForbidden++
                    continue
                  }
                  if (loaded.kind === 'failed') {
                    counts.actionsFailed++
                    actionListFailed = true
                    continue
                  }
                  const written = await opts.onAction(patient.id, actionId, loaded.body, sessionId)
                  if (written === 'failed') {
                    counts.actionsFailed++
                    actionListFailed = true
                  } else if (written === 'measure_failed') {
                    counts.actionsCaptured++
                    counts.measuresFailed++
                  } else {
                    counts.actionsCaptured++
                    if (written === 'measure') counts.measuresWritten++
                    else counts.actionsCaptureOnly++
                  }
                }
              }
            }
          }
        }

        if (!chartRead || actionListFailed) {
          counts.patientsFailed++
          streak++
        } else if (
          handling.kind === 'actions' &&
          chartRead &&
          !actionListFailed &&
          (stopActionGets || (actionListRead && !actionListBlocked))
        ) {
          streak = 0
        }
        if (streak >= NOAH_ES_CONSECUTIVE_FAILURE_CAP) {
          return finish(counts, true)
        }
        await opts.heartbeat()
      }

      if (page.length < opts.pageSize) break
      skip += page.length
    }
  } catch (err) {
    if (err instanceof NoahEsClientCredentialsRejected) {
      counts.credentialsRejected = true
      counts.stopReason = counts.stopReason ?? 'credentials_rejected'
      return { status: 'failed', counts }
    }
    if (err instanceof NoahEsUpstreamError) {
      counts.stopReason = counts.stopReason ?? 'list_failed'
      return { status: 'failed', counts }
    }
    throw err
  }

  return finish(counts, false)
}

function noteMatch(counts: NoahEsHarvestCounts, handling: NoahEsPatientHandling): void {
  if (
    handling.kind === 'ambiguous' ||
    handling.kind === 'guid_reuse' ||
    handling.kind === 'refused'
  ) {
    if (handling.kind === 'ambiguous') counts.patientsAmbiguous++
    if (handling.kind === 'refused') counts.patientsFailed++
    return
  }
  if (handling.kind !== 'actions') return
  switch (handling.match) {
    case 'guid':
      counts.patientsMatchedByGuid++
      break
    case 'patient_no':
      counts.patientsMatchedByPatientNo++
      break
    case 'name':
      counts.patientsMatchedByName++
      break
    case 'created':
      counts.patientsCreated++
      break
    case 'created_without_birth_date':
      counts.patientsCreatedWithoutBirthDate++
      break
    default: {
      const _exhaustive: never = handling.match
      throw new Error(`Unknown patient match: ${String(_exhaustive)}`)
    }
  }
}

async function collectPages(
  fetchPage: (skip: number) => Promise<NoahEsResourcePage>,
  idKeys: readonly string[],
): Promise<
  | { kind: 'ok'; ids: string[]; items: unknown[]; missingId: boolean }
  | { kind: 'forbidden' }
  | { kind: 'failed' }
> {
  const seen = new Set<string>()
  const items: unknown[] = []
  let skip = 0
  let missingId = false
  for (;;) {
    const page = await fetchPage(skip)
    if (page.kind !== 'ok') return page
    if (page.items.length === 0) break
    let added = 0
    for (const item of page.items) {
      const id = readNoahEsGuid(item, idKeys)
      if (id == null) {
        missingId = true
        continue
      }
      if (seen.has(id)) continue
      seen.add(id)
      items.push(item)
      added++
    }
    if (missingId || added === 0) break
    skip += page.items.length
  }
  return { kind: 'ok', ids: [...seen], items, missingId }
}

function finish(
  counts: NoahEsHarvestCounts,
  hitCap: boolean,
): {
  status: NoahEsBackfillStatus
  counts: NoahEsHarvestCounts
} {
  if (hitCap) counts.stopReason = counts.stopReason ?? 'failure_cap'
  if (counts.credentialsRejected || hitCap) {
    return { status: 'failed', counts }
  }
  if (counts.patientsFailed > 0 && counts.patientsSeen > counts.patientsFailed) {
    return { status: 'partial', counts }
  }
  if (counts.patientsFailed > 0 && counts.patientsSeen === counts.patientsFailed) {
    return { status: 'failed', counts }
  }
  return { status: 'succeeded', counts }
}
