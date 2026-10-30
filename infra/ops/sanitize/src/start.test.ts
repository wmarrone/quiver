import { ListTasksCommand, type ECSClient, type RunTaskCommand } from '@aws-sdk/client-ecs'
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
      send: async (command: RunTaskCommand | ListTasksCommand) => {
        if (command instanceof ListTasksCommand) return { taskArns: [] }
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
      startedBy?: string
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
    expect(input.startedBy).toBe('quiver-sanitize-run')
    expect(started.taskArn).toContain('task/sanitize')
    const empty = { send: async () => ({ tasks: [], taskArns: [] }) }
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

  it('refuses to start while a run task is live and sends no RunTask (Q1)', async () => {
    const sent: string[] = []
    const ecs = {
      send: async (command: object) => {
        sent.push(command.constructor.name)
        return { taskArns: ['arn:aws:ecs:us-east-2:1:task/sanitize/live'] }
      },
    }
    await expect(
      startRun({
        ecs: ecs as unknown as ECSClient,
        cluster: 'quiver-sanitize',
        taskDefinition: 'quiver-sanitize',
        subnets: ['subnet-a'],
        securityGroups: ['sg-a'],
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
      }),
    ).rejects.toThrow(/already live/)
    expect(sent).toEqual(['ListTasksCommand'])
  })
})
