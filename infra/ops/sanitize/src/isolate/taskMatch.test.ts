import { DescribeTasksCommand, ECSClient, ListTasksCommand } from '@aws-sdk/client-ecs'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import { listRunTasks, matchClone } from './taskMatch.js'

describe('task match', () => {
  it('keeps a running run task and ignores the reaper family', async () => {
    const ecs = mockClient(ECSClient)
    ecs.on(ListTasksCommand).resolves({ taskArns: ['arn:task/1'] })
    ecs.on(DescribeTasksCommand).resolves({
      tasks: [
        {
          taskArn: 'arn:task/1',
          taskDefinitionArn: 'arn:aws:ecs:us-east-2:000000000000:task-definition/quiver-sanitize:3',
          lastStatus: 'RUNNING',
          tags: [{ key: 'quiver:run-id', value: '20261028-abcd1234' }],
        },
        {
          taskArn: 'arn:task/2',
          taskDefinitionArn:
            'arn:aws:ecs:us-east-2:000000000000:task-definition/quiver-sanitize-reaper:1',
          lastStatus: 'RUNNING',
          tags: [{ key: 'quiver:run-id', value: '20261028-bbbbbbbb' }],
        },
      ],
    })
    const tasks = await listRunTasks(new ECSClient({}), 'sanitize', 'quiver-sanitize')
    const listed = ecs.commandCalls(ListTasksCommand).map((call) => call.args[0].input)
    expect(listed.map((input) => input.desiredStatus).sort()).toEqual(['RUNNING', 'STOPPED'])
    expect(listed.every((input) => input.startedBy === 'quiver-sanitize-run')).toBe(true)
    const described = ecs.commandCalls(DescribeTasksCommand)[0]?.args[0].input
    expect(described?.include).toEqual(['TAGS'])
    expect((described?.tasks ?? []).length).toBeLessThanOrEqual(100)
    expect(tasks).toHaveLength(1)
    expect(matchClone(tasks, '20261028-abcd1234').matched).toBe('running')
    expect(matchClone(tasks, '20261028-bbbbbbbb').matched).toBe('none')
    expect(matchClone('failed', '20261028-abcd1234').lookup).toBe('failed')
    expect(matchClone([], '20261028-abcd1234').matched).toBe('none')
    expect(
      matchClone(
        [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:task/1',
            family: 'quiver-sanitize',
            lastStatus: 'STOPPED',
            stoppedAt: 1,
            stoppingAt: null,
          },
        ],
        '20261028-abcd1234',
      ).matched,
    ).toBe('stopped')
    expect(
      matchClone(
        [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:task/1',
            family: 'quiver-sanitize',
            lastStatus: 'STOPPING',
            stoppedAt: null,
            stoppingAt: 2,
          },
        ],
        '20261028-abcd1234',
      ).matched,
    ).toBe('stopping')
    expect(
      matchClone(
        [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:task/1',
            family: 'quiver-sanitize',
            lastStatus: 'DEACTIVATING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
        '20261028-abcd1234',
      ).matched,
    ).toBe('stopping')
    expect(
      matchClone(
        [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:task/1',
            family: 'quiver-sanitize',
            lastStatus: 'DEPROVISIONING',
            stoppedAt: null,
            stoppingAt: 2,
          },
        ],
        '20261028-abcd1234',
      ).matched,
    ).toBe('stopping')
    expect(
      matchClone(
        [
          {
            runId: '20261028-abcd1234',
            taskArn: 'arn:task/1',
            family: 'quiver-sanitize',
            lastStatus: 'PENDING',
            stoppedAt: null,
            stoppingAt: null,
          },
        ],
        '20261028-abcd1234',
      ).matched,
    ).toBe('starting')
  })

  it('reads the run id from the container override when the tag is absent', async () => {
    const ecs = mockClient(ECSClient)
    ecs.reset()
    ecs.on(ListTasksCommand).resolves({})
    expect(await listRunTasks(new ECSClient({}), 'sanitize', 'quiver-sanitize')).toEqual([])
    ecs.reset()
    ecs.on(ListTasksCommand).resolves({ taskArns: ['arn:task/3'] })
    ecs.on(DescribeTasksCommand).resolves({
      tasks: [
        {
          taskDefinitionArn: 'arn:aws:ecs:us-east-2:000000000000:task-definition/quiver-sanitize:1',
          lastStatus: 'RUNNING',
          overrides: {
            containerOverrides: [
              { environment: [{ name: 'SANITIZE_RUN_ID', value: '20261028-cccccccc' }] },
            ],
          },
        },
        {},
      ],
    })
    const tasks = await listRunTasks(new ECSClient({}), 'sanitize', 'quiver-sanitize')
    expect(tasks).not.toBe('failed')
    if (tasks !== 'failed') expect(tasks[0]?.runId).toBe('20261028-cccccccc')
    ecs.reset()
    ecs.on(ListTasksCommand).resolves({ taskArns: ['arn:task/9'] })
    ecs.on(DescribeTasksCommand).resolves({})
    expect(await listRunTasks(new ECSClient({}), 'sanitize', 'quiver-sanitize')).toEqual([])
    ecs.reset()
    ecs.on(ListTasksCommand).resolves({ taskArns: ['arn:task/1'] })
    ecs.on(DescribeTasksCommand).resolves({ failures: [{ arn: 'arn:task/1', reason: 'MISSING' }] })
    expect(await listRunTasks(new ECSClient({}), 'sanitize', 'quiver-sanitize')).toBe('failed')
  })

  it('reports a failed lookup when ECS denies the call', async () => {
    const ecs = mockClient(ECSClient)
    ecs.on(ListTasksCommand).rejects(new Error('denied'))
    expect(await listRunTasks(new ECSClient({}), 'sanitize', 'quiver-sanitize')).toBe('failed')
  })
})
