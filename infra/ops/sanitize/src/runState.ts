import {
  buildRunFinal,
  splitQuarantine,
  type AuditSmoke,
  type CheckCompared,
  type CloneKind,
  type RunOutcome,
  type TeardownResult,
} from './audit/auditRecord.js'
import { createRunProgress, type RunProgress } from './measure/progress.js'
import { RunStop } from './parallel/workerScope.js'
import type { RunEnv } from './runEnv.js'
import type { SanitizeResult } from './sanitizeConnection.js'

export type StopAfter = 'gate' | 'probe' | 'coverage' | 'preflight'

export interface RunInput {
  runId: string
  stopAfter?: StopAfter
  asOf?: Date
}

export interface RunState {
  cloneId: string | null
  cloneKind: CloneKind
  smoke: AuditSmoke
  jsonWalkMs: number
  packKey: string | null
  packSha256: string | null
  pepper: string
  mapVersion: number
  mapSha256: string
  finished: boolean
  /** The first finish in flight, so a second caller waits for it instead of racing past it. */
  finishing?: Promise<{ teardownFailed: boolean; auditFailed: boolean }>
  stopRenewal?: () => void
  edgeCases?: SanitizeResult['edgeCases']
  jsonKeyDrops?: SanitizeResult['jsonKeyDrops']
  quarantineHashes?: SanitizeResult['quarantineHashes']
  taskId: string | null
  digest: string | null
  reason: string | null
  imageId: string | null
  compared: CheckCompared | null
  imageCommit: string | null
  /** True after the pin `run.check` is written, so an addendum refusal writes none. */
  pinChecked: boolean
  progress: RunProgress
  /** Set by SIGTERM. Workers read it before each page. */
  stop: RunStop
}

export function freshState(loaded: { map: { map_version: number }; mapSha256: string }): RunState {
  return {
    cloneId: null,
    cloneKind: 'clone',
    smoke: 'not_run',
    jsonWalkMs: 0,
    packKey: null,
    packSha256: null,
    pepper: 'pepper-not-loaded',
    mapVersion: loaded.map.map_version,
    mapSha256: loaded.mapSha256,
    finished: false,
    taskId: null,
    digest: null,
    reason: null,
    imageId: null,
    compared: null,
    imageCommit: null,
    pinChecked: false,
    progress: createRunProgress(),
    stop: new RunStop(),
  }
}
export function runLine(env: RunEnv, input: RunInput, state: RunState, asOf: Date) {
  return {
    runId: input.runId,
    operatorArn: env.operatorArn,
    asOf: asOf.toISOString(),
    mapVersion: state.mapVersion,
    mapSha256: state.mapSha256,
    sanitizerCommit: env.sanitizerCommit,
    censusEdition: env.censusEdition,
    censusSha256: env.censusSha256,
    stopAfter: input.stopAfter ?? null,
    pepper: state.pepper,
    taskId: state.taskId,
    digest: state.compared?.digest ?? state.digest,
  }
}

export function finalLine(
  env: RunEnv,
  input: RunInput,
  state: RunState,
  asOf: Date,
  outcome: RunOutcome,
  teardown: TeardownResult,
) {
  const hashes = (state.quarantineHashes ?? []).map((row) => ({
    table: row.table,
    column: row.column,
    reason: row.reason_code,
    hash: row.hash,
  }))
  return buildRunFinal({
    ...runLine(env, input, state, asOf),
    outcome,
    cloneKind: state.cloneKind,
    smoke: state.smoke,
    jsonWalkMs: state.jsonWalkMs,
    packKey: state.packKey,
    packSha256: state.packSha256,
    teardown,
    reason: state.reason,
    jsonKeyDrops: state.jsonKeyDrops,
    quarantineCounts: (state.edgeCases ?? []).map((column) => ({
      column: `${column.table}.${column.column}`,
      reason: column.reason_code,
      rows: column.rows_affected,
    })),
    phaseTotals: state.progress.totals,
    cloneReadyAt: state.progress.cloneReadyAt,
    writesStartAt: state.progress.writesStartAt,
    cloneReadyToFinalMs:
      state.progress.cloneReadyAt === null
        ? null
        : Date.now() - Date.parse(state.progress.cloneReadyAt),
    quarantineHashes: splitQuarantine(hashes)[0],
  })
}
