import { StopTaskCommand, type ECSClient } from '@aws-sdk/client-ecs'
import { GetCallerIdentityCommand, type STSClient } from '@aws-sdk/client-sts'
import { RUN_ID, type AuditSink } from '../audit/auditRecord.js'
import {
  buildStopIntent,
  buildStopOutcome,
  STOP_REASON,
  stopStream,
  type StopOutcome,
} from '../audit/stopRecord.js'
import { listRunTasks } from '../isolate/taskMatch.js'
import { logInfo } from '../log.js'
import { RUN_FAMILY } from '../pin/targets.js'

// QVR-256 slice 6 (BH256R-5). Operator role only. The IAM policy lets this role stop only a task
// that carries `quiver:sanitize-run=true`, and this client refuses an untagged task first, so the
// refusal does not depend on an AWS error. The intent line is written before StopTask, and a
// failed write stops the stop. The outcome line is best effort.

export interface StopDeps {
  ecs: ECSClient
  sts: STSClient
  /** The audit group. The operator role writes `stop/*` streams there. */
  audit: AuditSink
  cluster: string
  now?: () => number
}

export interface StopResult {
  taskArn: string
}

async function callerArn(sts: STSClient): Promise<string> {
  const identity = await sts.send(new GetCallerIdentityCommand({}))
  if (!identity.Arn) throw new Error('stop cannot name the caller')
  return identity.Arn
}

async function recordOutcome(
  deps: StopDeps,
  stream: string,
  line: { runId: string; operatorArn: string; outcome: StopOutcome; nowMs: number },
): Promise<void> {
  try {
    await deps.audit.write(stream, buildStopOutcome(line))
  } catch {
    // The intent line is already on record, and the stop itself has been decided.
    logInfo('stop outcome not recorded')
  }
}

/** The run's task that is not yet stopped, refused unless it carries the sanitize run tag. */
async function findStoppable(deps: StopDeps, runId: string): Promise<string> {
  const tasks = await listRunTasks(deps.ecs, deps.cluster, RUN_FAMILY)
  if (tasks === 'failed') throw new Error('stop cannot list the task')
  const task = tasks.find((item) => item.runId === runId && item.lastStatus !== 'STOPPED')
  if (task === undefined) throw new Error('stop has no task for that run')
  if (task.sanitizeRun !== true) throw new Error('stop refuses a task without the run tag')
  return task.taskArn
}

export async function stopRun(deps: StopDeps, runId: string): Promise<StopResult> {
  if (!RUN_ID.test(runId)) throw new Error('stop run id is not the generated format')
  const taskArn = await findStoppable(deps, runId)
  const operatorArn = await callerArn(deps.sts)
  const nowMs = (deps.now ?? Date.now)()
  const stream = stopStream(runId, nowMs)
  // Fails closed: no record, no stop.
  await deps.audit.write(stream, buildStopIntent({ runId, operatorArn, nowMs }))
  try {
    await deps.ecs.send(
      new StopTaskCommand({ cluster: deps.cluster, task: taskArn, reason: STOP_REASON }),
    )
  } catch (error) {
    await recordOutcome(deps, stream, { runId, operatorArn, outcome: 'failed', nowMs })
    throw error
  }
  await recordOutcome(deps, stream, { runId, operatorArn, outcome: 'stopped', nowMs })
  return { taskArn }
}
