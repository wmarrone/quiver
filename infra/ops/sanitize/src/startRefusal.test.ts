import {
  CloudWatchLogsClient,
  CreateLogStreamCommand,
  PutLogEventsCommand,
} from '@aws-sdk/client-cloudwatch-logs'
import {
  DescribeTaskDefinitionCommand,
  ECSClient,
  ListTasksCommand,
  RunTaskCommand,
} from '@aws-sdk/client-ecs'
import { ECRClient } from '@aws-sdk/client-ecr'
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import { mockClient } from 'aws-sdk-client-mock'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { main, reportCommandFailure } from './cli.js'
import { fixtureSteadyText } from './pin/deployedReleaseFixture.js'
import { SENTINEL_DIGEST } from './pin/targets.js'

const ecs = mockClient(ECSClient)
const ecr = mockClient(ECRClient)
const ssm = mockClient(SSMClient)
const logs = mockClient(CloudWatchLogsClient)

const env = {
  SANITIZE_ECS_CLUSTER: 'quiver-sanitize',
  SANITIZE_TASK_DEFINITION: 'quiver-sanitize',
  SANITIZE_SUBNETS: 'subnet-a',
  SANITIZE_SECURITY_GROUPS: 'sg-a',
  SANITIZE_OPERATOR_ARN: 'arn:aws:iam::1:role/sanitize-operator',
  SANITIZE_AUDIT_LOG_GROUP: 'audit-group',
}

describe('start refusal (QVR-151 AC 16)', () => {
  beforeEach(() => {
    ecs.reset()
    ecr.reset()
    ssm.reset()
    logs.reset()
    for (const [key, value] of Object.entries(env)) process.env[key] = value
    ecs.on(ListTasksCommand).resolves({ taskArns: [] })
    ecs.on(DescribeTaskDefinitionCommand).resolves({
      taskDefinition: {
        family: 'quiver-sanitize',
        revision: 1,
        containerDefinitions: [
          {
            name: 'sanitize',
            image: `registry.example/quiver-sanitize@${SENTINEL_DIGEST}`,
          },
        ],
      },
    })
    ssm.on(GetParameterCommand).resolves({ Parameter: { Value: fixtureSteadyText() } })
    logs.on(CreateLogStreamCommand).resolves({})
    logs.on(PutLogEventsCommand).resolves({})
  })

  afterEach(() => {
    for (const key of Object.keys(env)) delete process.env[key]
  })

  it('prints the reason and does not call RunTask, including a stop-after run', async () => {
    const stdout: string[] = []
    const write = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      stdout.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      await expect(main(['start', '--stop-after', 'probe'])).rejects.toThrow(/pin_missing/)
      reportCommandFailure(new Error('patient@example.com'))
    } finally {
      process.stdout.write = write
    }
    const text = stdout.join('')
    expect(text).toContain('pin_missing')
    expect(text).not.toContain('patient@example.com')
    expect(text).not.toContain('dkr.ecr')
    expect(ecs.commandCalls(RunTaskCommand)).toHaveLength(0)
    expect(ecr.calls()).toHaveLength(0)
  })
})
