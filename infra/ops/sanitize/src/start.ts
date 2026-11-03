import { randomBytes } from 'node:crypto'
import { RunTaskCommand, type ECSClient } from '@aws-sdk/client-ecs'
import { assertNoLiveRun, RUN_STARTED_BY } from './isolate/liveRuns.js'
import { assertRunId } from './isolate/preflight.js'
import { logInfo } from './log.js'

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
  taskDefinition: string
  subnets: readonly string[]
  securityGroups: readonly string[]
  operatorArn: string
  command?: readonly string[]
  now?: Date
}

export async function startRun(input: StartInput): Promise<{ runId: string; taskArn: string }> {
  await assertNoLiveRun(input.ecs, input.cluster)
  const runId = generateRunId(input.now)
  const started = await input.ecs.send(
    new RunTaskCommand({
      cluster: input.cluster,
      taskDefinition: input.taskDefinition,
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
