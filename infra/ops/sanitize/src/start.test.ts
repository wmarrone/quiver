import type { ECSClient, RunTaskCommand } from '@aws-sdk/client-ecs'
import { describe, expect, it } from 'vitest'
import { generateRunId, startRun } from './start.js'

describe('start (QVR-19-AC37)', () => {
  it('builds a run id that cannot contain prod or test', () => {
    const runId = generateRunId(new Date('2026-10-28T12:00:00Z'), Buffer.from('abcd1234', 'hex'))
    expect(runId).toBe('20261028-abcd1234')
    expect(runId.includes('prod') || runId.includes('test')).toBe(false)
  })

  it('passes the run id and the operator ARN to RunTask', async () => {
    const sent: unknown[] = []
    const ecs = {
      send: async (command: RunTaskCommand) => {
        sent.push(command.input)
        return { tasks: [{ taskArn: 'arn:aws:ecs:us-east-2:1:task/sanitize/abc' }] }
      },
    }
    const started = await startRun({
      ecs: ecs as unknown as ECSClient,
      cluster: 'quiver-sanitize',
      taskDefinition: 'quiver-sanitize',
      subnets: ['subnet-a'],
      securityGroups: ['sg-a'],
      operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
      command: ['run', '--stop-after', 'probe'],
      now: new Date('2026-10-28T12:00:00Z'),
    })
    const input = sent[0] as {
      overrides?: {
        containerOverrides?: {
          environment?: { name: string; value: string }[]
          command?: string[]
        }[]
      }
    }
    expect(input.overrides?.containerOverrides?.[0]?.environment).toEqual([
      { name: 'SANITIZE_RUN_ID', value: started.runId },
      { name: 'SANITIZE_OPERATOR_ARN', value: 'arn:aws:iam::1:role/sanitize-operator' },
    ])
    expect(input.overrides?.containerOverrides?.[0]?.command).toEqual([
      'run',
      '--stop-after',
      'probe',
    ])
    expect(started.taskArn).toContain('task/sanitize')
    const empty = { send: async () => ({ tasks: [] }) }
    await expect(
      startRun({
        ecs: empty as unknown as ECSClient,
        cluster: 'quiver-sanitize',
        taskDefinition: 'quiver-sanitize',
        subnets: ['subnet-a'],
        securityGroups: ['sg-a'],
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        now: new Date('2026-10-28T12:00:00Z'),
      }),
    ).rejects.toThrow(/no task ARN/)
  })
})
