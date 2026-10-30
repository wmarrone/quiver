import type { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs'
import {
  CreateLogStreamCommand,
  PutLogEventsCommand,
  ResourceAlreadyExistsException,
} from '@aws-sdk/client-cloudwatch-logs'
import { purposeCheck } from './purposeCheck.js'

export type AuditSmoke = 'pass' | 'fail' | 'not_run'
export type CloneKind = 'clone' | 'snapshot'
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
export function assertNoSecret(line: object, pepper: string): void {
  for (const [key, value] of Object.entries(line)) {
    if (typeof value !== 'string') continue
    if (pepper.length > 0 && value === pepper) throw new Error('audit line matches the pepper')
    if (key !== 'operator_arn' && value.includes('@')) {
      throw new Error(`audit line ${key} contains @`)
    }
  }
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
}

export interface RunFinalInput extends RunStartInput {
  outcome: RunOutcome
  cloneKind: CloneKind
  smoke: AuditSmoke
  jsonWalkMs: number
  packKey: string | null
  packSha256: string | null
  teardown: TeardownResult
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
  }
}

export function buildRunStart(input: RunStartInput): Record<string, unknown> {
  const line = runBase(input, 'run.start')
  assertNoSecret(line, input.pepper)
  return line
}

export function buildRunFinal(input: RunFinalInput): Record<string, unknown> {
  if (!Number.isFinite(input.jsonWalkMs) || input.jsonWalkMs < 0) {
    throw new Error('audit json_walk_ms is invalid')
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

/** One JSON line per event, on a stream the caller names (`run/<id>` or `fetch/<id>/<epoch>`). */
export interface AuditSink {
  write: (stream: string, line: Record<string, unknown>) => Promise<void>
}

export interface AuditSinkOptions {
  client: CloudWatchLogsClient
  group: string
  now?: () => number
}

const STREAM = /^(run|fetch)\/\d{8}-[0-9a-f]{8}(\/\d+)?$/

/**
 * Audit sink backed by CloudWatch Logs. The group is write-only for the roles
 * that use this class. A failed write throws: callers fail closed.
 */
export function createAuditSink(options: AuditSinkOptions): AuditSink {
  const created = new Set<string>()
  const now = options.now ?? Date.now
  return {
    write: async (stream, line) => {
      if (!STREAM.test(stream)) throw new Error('audit stream name is not run/<id> or fetch/<id>')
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
