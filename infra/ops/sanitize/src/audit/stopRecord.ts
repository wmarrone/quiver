import { assertNoSecret, RUN_ID } from './auditRecord.js'

// QVR-256 slice 6. The operator's `stop` writes its intent here before it calls StopTask, so a
// stop that cannot be recorded does not happen. Lines carry the run id and the operator role
// session, the same two facts a fetch record carries. No clone, host or data.

/** The one reason string every stop sends to ECS. */
export const STOP_REASON = 'operator-stop'

export type StopOutcome = 'stopped' | 'failed'

export interface StopIntentInput {
  runId: string
  operatorArn: string
  nowMs?: number
}

export interface StopOutcomeInput extends StopIntentInput {
  outcome: StopOutcome
}

function assertRun(runId: string): void {
  if (!RUN_ID.test(runId)) throw new Error('audit run id is not the generated format')
}

/** `stop/<run id>/<epoch seconds>`. One stream per stop, like a fetch. */
export function stopStream(runId: string, nowMs: number): string {
  assertRun(runId)
  return `stop/${runId}/${Math.floor(nowMs / 1000)}`
}

export function buildStopIntent(input: StopIntentInput): Record<string, unknown> {
  assertRun(input.runId)
  const line = {
    event: 'stop.intent',
    run_id: input.runId,
    operator_arn: input.operatorArn,
    reason: STOP_REASON,
    at: new Date(input.nowMs ?? Date.now()).toISOString(),
  }
  assertNoSecret(line, '')
  return line
}

export function buildStopOutcome(input: StopOutcomeInput): Record<string, unknown> {
  assertRun(input.runId)
  const line = {
    event: 'stop.outcome',
    run_id: input.runId,
    operator_arn: input.operatorArn,
    outcome: input.outcome,
    at: new Date(input.nowMs ?? Date.now()).toISOString(),
  }
  assertNoSecret(line, '')
  return line
}
