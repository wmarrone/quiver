import { randomBytes } from 'node:crypto'
import { RunTaskCommand, type ECSClient } from '@aws-sdk/client-ecs'
import { buildStartCheck, type AuditSink } from './audit/auditRecord.js'
import { assertNoLiveRun, RUN_STARTED_BY } from './isolate/liveRuns.js'
import { assertRunId } from './isolate/preflight.js'
import { logInfo } from './log.js'
import { PinLookupError, type PinClock, realClock } from './pin/pinClients.js'
import { assertConstant, type PinDecision } from './pin/pinCheck.js'
import { comparedOf } from './pin/reasons.js'
import { waitForSteady } from './pin/rolloutWait.js'
import { RUN_FAMILY } from './pin/targets.js'
import { assertTaskEnvironment } from './pin/taskPin.js'

export function generateRunId(now: Date = new Date(), bytes: Buffer = randomBytes(4)): string {
  const year = String(now.getUTCFullYear())
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const day = String(now.getUTCDate()).padStart(2, '0')
  const runId = `${year}${month}${day}-${bytes.toString('hex')}`
  assertRunId(runId)
  return runId
}

export interface StartInput {
  ecs: ECSClient
  cluster: string
  /** Empty or the family constant. Any other value is `pin_unresolved`. */
  taskDefinition?: string
  subnets: readonly string[]
  securityGroups: readonly string[]
  operatorArn: string
  command?: readonly string[]
  now?: Date
  clock?: PinClock
  resolvePin: () => Promise<{ decision: PinDecision }>
  audit: AuditSink
}

function refused(decision: PinDecision): PinDecision {
  const fields: Record<string, unknown> = { ...decision.compared }
  logInfo('pin refused', fields)
  return decision
}

async function writeCheck(input: StartInput, runId: string, decision: PinDecision): Promise<void> {
  try {
    await input.audit.write(
      `start/${runId}`,
      buildStartCheck({
        runId,
        outcome: decision.outcome === 'allowed' ? 'allowed' : 'refused',
        compared: decision.compared,
      }),
    )
  } catch {
    logInfo('pin refused', { reason: 'audit_failed' })
    throw new Error('audit_failed')
  }
}

async function refuseUnresolved(input: StartInput, runId: string): Promise<never> {
  const decision: PinDecision = {
    outcome: 'refused',
    reason: 'pin_unresolved',
    compared: comparedOf({ reason: 'pin_unresolved' }),
    familyRevision: null,
    digest: null,
  }
  await writeCheck(input, runId, decision)
  refused(decision)
  throw new Error('pin_unresolved')
}

async function decidePin(input: StartInput): Promise<PinDecision> {
  const clock = input.clock ?? realClock
  try {
    let decision = (await input.resolvePin()).decision
    if (decision.reason === 'api_deploying') {
      decision = await waitForSteady(() => input.resolvePin().then((read) => read.decision), clock)
    }
    return decision
  } catch (error) {
    return {
      outcome: 'refused',
      reason: 'lookup_failed',
      compared:
        error instanceof PinLookupError ? error.compared : comparedOf({ reason: 'lookup_failed' }),
      familyRevision: null,
      digest: null,
    }
  }
}

export async function startRun(input: StartInput): Promise<{ runId: string; taskArn: string }> {
  await assertNoLiveRun(input.ecs, input.cluster)
  const runId = generateRunId(input.now)
  try {
    assertConstant(input.taskDefinition, RUN_FAMILY)
    assertTaskEnvironment(process.env)
  } catch {
    await refuseUnresolved(input, runId)
  }
  const decision = await decidePin(input)
  await writeCheck(input, runId, decision)
  if (decision.outcome !== 'allowed' || decision.familyRevision === null) {
    refused(decision)
    throw new Error(decision.reason ?? 'pin_unresolved')
  }
  const started = await input.ecs.send(
    new RunTaskCommand({
      cluster: input.cluster,
      taskDefinition: decision.familyRevision,
      launchType: 'FARGATE',
      startedBy: RUN_STARTED_BY,
      tags: [
        { key: 'quiver:sanitize-run', value: 'true' },
        { key: 'quiver:run-id', value: runId },
      ],
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: [...input.subnets],
          securityGroups: [...input.securityGroups],
          assignPublicIp: 'DISABLED',
        },
      },
      overrides: {
        containerOverrides: [
          {
            name: 'sanitize',
            environment: [
              { name: 'SANITIZE_RUN_ID', value: runId },
              { name: 'SANITIZE_OPERATOR_ARN', value: input.operatorArn },
            ],
            ...(input.command === undefined ? {} : { command: [...input.command] }),
          },
        ],
      },
    }),
  )
  const taskArn = started.tasks?.[0]?.taskArn
  if (!taskArn) throw new Error('RunTask returned no task ARN')
  logInfo('sanitize task started', { runId, taskArn })
  return { runId, taskArn }
}
