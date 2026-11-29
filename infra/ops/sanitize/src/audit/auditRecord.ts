import type { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs'
import {
  CreateLogStreamCommand,
  PutLogEventsCommand,
  ResourceAlreadyExistsException,
} from '@aws-sdk/client-cloudwatch-logs'
import { PHASES } from '../measure/progress.js'
import { formatWord } from '../pin/reasons.js'
import type { JsonKeyDrop } from '../schema-coverage/jsonDropWarning.js'
import { purposeCheck } from './purposeCheck.js'

export type AuditSmoke = 'pass' | 'fail' | 'not_run'
export type CloneKind = 'clone'
export type RunOutcome = 'success' | 'failed' | 'aborted'
export type TeardownResult = 'ok' | 'failed' | 'none'
export type FetchOutcome = 'downloaded' | 'refused' | 'failed'

export const RUN_ID = /^\d{8}-[0-9a-f]{8}$/
export const HEX_64 = /^[0-9a-f]{64}$/
export const HEX_40 = /^[0-9a-f]{40}$/

/**
 * Checks every audit line passes before it is written: strings never equal the
 * pepper and never carry an `@`, except the operator ARN, which is a role
 * session name. No patient, hostname, or pepper reaches the audit group.
 */
function rejectSecret(key: string, value: string, pepper: string): void {
  if (pepper.length > 0 && value === pepper) throw new Error('audit line matches the pepper')
  if (key !== 'operator_arn' && value.includes('@')) {
    throw new Error(`audit line ${key} contains @`)
  }
}

function walkSecrets(key: string, value: unknown, pepper: string): void {
  if (typeof value === 'string') {
    rejectSecret(key, value, pepper)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) walkSecrets(key, item, pepper)
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [child, nested] of Object.entries(value)) walkSecrets(child, nested, pepper)
  }
}

export function assertNoSecret(line: object, pepper: string): void {
  walkSecrets('line', line, pepper)
}

function assertRunId(runId: string): void {
  if (!RUN_ID.test(runId)) throw new Error('audit run_id is not the generated format')
}

export interface RunStartInput {
  runId: string
  operatorArn: string
  asOf: string
  mapVersion: number
  mapSha256: string
  sanitizerCommit: string
  censusEdition: string
  censusSha256: string
  stopAfter: string | null
  pepper: string
  /** Task id from `/task`. Null on lines written before the task is known. */
  taskId?: string | null
  /** Image digest, `sha256:` plus 64 hex, or a closed word. */
  digest?: string | null
}

export interface RunFinalInput extends RunStartInput {
  outcome: RunOutcome
  cloneKind: CloneKind
  smoke: AuditSmoke
  jsonWalkMs: number
  packKey: string | null
  packSha256: string | null
  teardown: TeardownResult
  quarantineCounts?: { column: string; reason: string; rows: number }[]
  quarantineHashes?: readonly QuarantineAuditHash[]
  /**
   * A pin or schema refusal code, or `unmapped_json_path` with an optional `:<table>.<path>`
   * (never a stored value), or null.
   */
  reason?: string | null
  /** Dropped unknown keys. Empty when none. Paths are mapped ancestors, never raw keys. */
  jsonKeyDrops?: readonly JsonKeyDrop[]
  /** Wall-clock per phase. Absent keys are phases the run did not reach. */
  phaseTotals?: Readonly<Record<string, { ms: number; rows: number }>>
  cloneReadyAt?: string | null
  writesStartAt?: string | null
  cloneReadyToFinalMs?: number | null
}

/** One keyed hash. The table, column, and reason stay with the hash. */
export interface QuarantineAuditHash {
  table: string
  column: string
  reason: string
  hash: string
}

export const HASH_BUDGET = 150_000

/** Split so each group’s JSON stays inside the CloudWatch budget. Hashes are not shortened. */
function hashBytes(row: QuarantineAuditHash): number {
  return Buffer.byteLength(JSON.stringify(row)) + 1
}

export function splitQuarantine(rows: readonly QuarantineAuditHash[]): QuarantineAuditHash[][] {
  const groups: QuarantineAuditHash[][] = []
  let current: QuarantineAuditHash[] = []
  let used = 2
  for (const row of rows) {
    const size = hashBytes(row)
    if (current.length > 0 && used + size > HASH_BUDGET) {
      groups.push(current)
      current = [row]
      used = 2 + size
      continue
    }
    current.push(row)
    used += size
  }
  if (current.length > 0) groups.push(current)
  return groups
}

function runBase(input: RunStartInput, event: string): Record<string, unknown> {
  assertRunId(input.runId)
  if (!HEX_64.test(input.mapSha256) || !HEX_64.test(input.censusSha256)) {
    throw new Error('audit hash is not 64 hex')
  }
  if (!HEX_40.test(input.sanitizerCommit)) throw new Error('audit sanitizer_commit is not 40 hex')
  return {
    event,
    run_id: input.runId,
    operator_arn: input.operatorArn,
    source_cluster: 'quiver-prod-aurora',
    clone_id: `quiver-sanitize-${input.runId}`,
    as_of: input.asOf,
    map_version: input.mapVersion,
    map_sha256: input.mapSha256,
    sanitizer_commit: input.sanitizerCommit,
    census_edition: input.censusEdition,
    census_sha256: input.censusSha256,
    stop_after: input.stopAfter,
    target: 'portable_pack',
    task_id: input.taskId ?? null,
    digest: input.digest ?? null,
  }
}

export function buildRunStart(input: RunStartInput): Record<string, unknown> {
  const line = runBase(input, 'run.start')
  assertNoSecret(line, input.pepper)
  return line
}

export interface CheckCompared {
  reason: string
  pinned_commit: string
  release_tag: string
  digest: string
  deployed_commit: string
  deployed_tag: string
  family: string
  revision: string
  wait_ms: string
}

const MIGRATION_HEAD = /^(?:unread|malformed|unreadable|\d{13})$/
const MIGRATION_WORD = /^(?:unread|match|mismatch|malformed|unreadable)$/
const IMAGE_ID = /^sha256:[0-9a-f]{64}$/

function closedWord(value: string, pattern: RegExp): string {
  return pattern.test(value) ? value : 'malformed'
}

/** `start.check` on `start/<run id>`. Compared fields are already format-checked. */
export function buildStartCheck(input: {
  runId: string
  outcome: 'allowed' | 'refused'
  compared: CheckCompared
}): Record<string, unknown> {
  assertRunId(input.runId)
  const line = {
    event: 'start.check',
    run_id: input.runId,
    outcome: input.outcome,
    reason: input.outcome === 'allowed' ? null : input.compared.reason,
    pinned_commit: input.compared.pinned_commit,
    release_tag: input.compared.release_tag,
    digest: input.compared.digest,
    deployed_commit: input.compared.deployed_commit,
    deployed_tag: input.compared.deployed_tag,
    family: input.compared.family,
    revision: input.compared.revision,
    wait_ms: input.compared.wait_ms,
  }
  assertNoSecret(line, '')
  return line
}

/**
 * `run.check` on `run/<run id>`. The operator ARN is the value start supplied.
 * The image id is the metadata value, stored as a digest or `malformed`.
 */
export function buildRunCheck(input: {
  runId: string
  taskId: string
  operatorArn: string
  outcome: 'allowed' | 'refused'
  compared: CheckCompared
  imageId: string | null
  imageCommit: string | null
  migrationHead: string
  migrationNames: string
  safeColumns: string
  runIdTag: string
  /** Schema refusals replace the pin reason. An allowed check keeps it null. */
  reason?: string | null
}): Record<string, unknown> {
  assertRunId(input.runId)
  const refusedReason = input.reason ?? input.compared.reason
  const line = {
    event: 'run.check',
    run_id: input.runId,
    task_id: closedWord(input.taskId, /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/),
    operator_arn: input.operatorArn,
    operator_arn_source: 'supplied',
    outcome: input.outcome,
    reason: input.outcome === 'allowed' ? null : formatWord(refusedReason, 'reason'),
    pinned_commit: input.compared.pinned_commit,
    release_tag: input.compared.release_tag,
    digest: input.compared.digest,
    deployed_commit: input.compared.deployed_commit,
    deployed_tag: input.compared.deployed_tag,
    family: input.compared.family,
    revision: input.compared.revision,
    wait_ms: input.compared.wait_ms,
    image_id: input.imageId !== null && IMAGE_ID.test(input.imageId) ? input.imageId : 'malformed',
    image_commit:
      input.imageCommit !== null && HEX_40.test(input.imageCommit)
        ? input.imageCommit
        : 'unreadable',
    migration_head: closedWord(input.migrationHead, MIGRATION_HEAD),
    migration_names: closedWord(input.migrationNames, MIGRATION_WORD),
    safe_columns: closedWord(input.safeColumns, MIGRATION_WORD),
    run_id_tag: closedWord(input.runIdTag, /^(?:unread|match|malformed)$/),
  }
  assertNoSecret(line, '')
  return line
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function assertTimings(input: RunFinalInput): void {
  for (const [phase, total] of Object.entries(input.phaseTotals ?? {})) {
    if (!(PHASES as readonly string[]).includes(phase)) throw new Error('audit phase_totals key')
    if (
      !Number.isFinite(total.ms) ||
      total.ms < 0 ||
      !Number.isFinite(total.rows) ||
      total.rows < 0
    ) {
      throw new Error('audit phase_totals value')
    }
  }
  for (const stamp of [input.cloneReadyAt, input.writesStartAt]) {
    if (stamp !== null && stamp !== undefined && !ISO_INSTANT.test(stamp)) {
      throw new Error('audit timestamp is invalid')
    }
  }
  const span = input.cloneReadyToFinalMs
  if (span !== null && span !== undefined && (!Number.isFinite(span) || span < 0)) {
    throw new Error('audit clone_ready_to_final_ms is invalid')
  }
}

export function buildRunFinal(input: RunFinalInput): Record<string, unknown> {
  if (!Number.isFinite(input.jsonWalkMs) || input.jsonWalkMs < 0) {
    throw new Error('audit json_walk_ms is invalid')
  }
  assertTimings(input)
  const hashes = input.quarantineHashes ?? []
  if (Buffer.byteLength(JSON.stringify(hashes)) > HASH_BUDGET) {
    throw new Error('audit quarantine exceeds 200 KB')
  }
  const line = {
    ...runBase(input, 'run.final'),
    outcome: input.outcome,
    clone_kind: input.cloneKind,
    smoke: input.smoke,
    json_walk_ms: input.jsonWalkMs,
    pack_key: input.packKey,
    pack_sha256: input.packSha256,
    teardown: input.teardown,
    reason: input.reason ?? null,
    json_key_drops: input.jsonKeyDrops ?? [],
    quarantine_counts: input.quarantineCounts ?? [],
    quarantine_hashes: hashes,
    phase_totals: input.phaseTotals ?? {},
    clone_ready_at: input.cloneReadyAt ?? null,
    writes_start_at: input.writesStartAt ?? null,
    clone_ready_to_final_ms: input.cloneReadyToFinalMs ?? null,
  }
  assertNoSecret(line, input.pepper)
  return line
}

/** Overflow hashes from a final line that would pass 200 KB. Same stream as `run.final`. */
export function buildRunQuarantine(
  runId: string,
  hashes: readonly QuarantineAuditHash[],
): Record<string, unknown> {
  const line = { event: 'run.quarantine', run_id: runId, quarantine_hashes: hashes }
  if (Buffer.byteLength(JSON.stringify(line)) > 200_000)
    throw new Error('audit quarantine exceeds 200 KB')
  return line
}

const REAP_EVENTS = ['reap.delete', 'reap.skip', 'task-stop'] as const

export type ReapEvent = (typeof REAP_EVENTS)[number]

/** The reaper writes only these three events. A run event is a type error and a throw. */
export function buildReapEvent(input: {
  event: ReapEvent
  cloneId: string
  reason: string
  runId?: string | null
}): Record<string, unknown> {
  if (!(REAP_EVENTS as readonly string[]).includes(input.event)) {
    throw new Error('reaper cannot emit that event')
  }
  const line = {
    event: input.event,
    run_id: input.runId ?? null,
    clone_id: input.cloneId,
    reason: input.reason,
  }
  assertNoSecret(line, '')
  return line
}

export function buildRunNotice(input: {
  runId: string
  column: string
  share: number
  reason: string
  pepper: string
}): Record<string, unknown> {
  assertRunId(input.runId)
  const line = {
    event: 'run.notice',
    run_id: input.runId,
    column: input.column,
    share: input.share,
    reason: input.reason,
  }
  assertNoSecret(line, input.pepper)
  return line
}

export interface FetchPurposeInput {
  runId: string
  operatorArn: string
  purpose: string
  nowMs?: number
}

/** The purpose record. Written before any object is read. */
export function buildFetchPurpose(input: FetchPurposeInput): Record<string, unknown> {
  assertRunId(input.runId)
  purposeCheck(input.purpose)
  const line = {
    event: 'fetch.purpose',
    run_id: input.runId,
    operator_arn: input.operatorArn,
    purpose: input.purpose,
    at: new Date(input.nowMs ?? Date.now()).toISOString(),
  }
  assertNoSecret(line, '')
  return line
}

export interface FetchOutcomeInput {
  runId: string
  operatorArn: string
  outcome: FetchOutcome
  reason: string | null
  packSha256: string | null
  nowMs?: number
}

export function buildFetchOutcome(input: FetchOutcomeInput): Record<string, unknown> {
  assertRunId(input.runId)
  const line = {
    event: 'fetch.outcome',
    run_id: input.runId,
    operator_arn: input.operatorArn,
    outcome: input.outcome,
    reason: input.reason,
    pack_sha256: input.packSha256,
    at: new Date(input.nowMs ?? Date.now()).toISOString(),
  }
  assertNoSecret(line, '')
  return line
}

/** One JSON line per event, on a stream the caller names (`run/<id>`, `fetch/<id>/<epoch>` or `stop/<id>/<epoch>`). */
export interface AuditSink {
  write: (stream: string, line: Record<string, unknown>) => Promise<void>
}

export interface AuditSinkOptions {
  client: CloudWatchLogsClient
  group: string
  now?: () => number
}

const STREAM =
  /^(?:run|fetch)\/\d{8}-[0-9a-f]{8}(?:\/\d+)?$|^start\/\d{8}-[0-9a-f]{8}$|^stop\/\d{8}-[0-9a-f]{8}\/\d+$|^reap\/[A-Za-z0-9_-]{1,40}$/

/**
 * Audit sink backed by CloudWatch Logs. The group is write-only for the roles
 * that use this class. A failed write throws: callers fail closed.
 */
export function createAuditSink(options: AuditSinkOptions): AuditSink {
  const created = new Set<string>()
  const now = options.now ?? Date.now
  return {
    write: async (stream, line) => {
      if (!STREAM.test(stream)) {
        throw new Error(
          'audit stream name is not run/<id>, fetch/<id>, start/<id>, stop/<id>/<epoch>, or reap/<pass>',
        )
      }
      if (!created.has(stream)) {
        try {
          await options.client.send(
            new CreateLogStreamCommand({ logGroupName: options.group, logStreamName: stream }),
          )
        } catch (error) {
          if (!(error instanceof ResourceAlreadyExistsException)) throw error
        }
        created.add(stream)
      }
      await options.client.send(
        new PutLogEventsCommand({
          logGroupName: options.group,
          logStreamName: stream,
          logEvents: [{ timestamp: now(), message: JSON.stringify(line) }],
        }),
      )
    },
  }
}
