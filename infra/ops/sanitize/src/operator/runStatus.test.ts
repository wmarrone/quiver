import {
  CloudWatchLogsClient,
  GetLogEventsCommand,
  ResourceNotFoundException,
} from '@aws-sdk/client-cloudwatch-logs'
import {
  DescribeTaskDefinitionCommand,
  DescribeTasksCommand,
  ECSClient,
  ListTasksCommand,
  type TaskDefinition,
} from '@aws-sdk/client-ecs'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import { logLocation, progressOf, runStatus } from './runStatus.js'

const RUN_ID = '20261028-abcd1234'
const TASK = 'arn:aws:ecs:us-east-2:1:task/quiver-sanitize/0123abcd'
const DEFINITION = 'arn:aws:ecs:us-east-2:1:task-definition/quiver-sanitize:7'
const NOW = 1_800_000_100_000

const ecsMock = mockClient(ECSClient)
const logsMock = mockClient(CloudWatchLogsClient)

const progressLine = (fields: Record<string, unknown>): string =>
  `remap ${JSON.stringify({ phase: 'remap', event: 'phase.progress', ...fields })}`

function setTask(lastStatus: string, tagged = true): void {
  ecsMock.on(ListTasksCommand).resolves({ taskArns: [TASK] })
  ecsMock.on(DescribeTasksCommand).resolves({
    tasks: [
      {
        taskArn: TASK,
        taskDefinitionArn: DEFINITION,
        lastStatus,
        tags: tagged ? [{ key: 'quiver:run-id', value: RUN_ID }] : [],
      },
    ],
    failures: [],
  })
}

function setLogs(task: string[], audit: string[] | 'missing'): void {
  logsMock.on(GetLogEventsCommand).callsFake((input: { logStreamName?: string }) => {
    if (input.logStreamName === `run/${RUN_ID}`) {
      if (audit === 'missing') throw new ResourceNotFoundException({ message: 'x', $metadata: {} })
      return { events: audit.map((message) => ({ message, timestamp: NOW - 60_000 })) }
    }
    return { events: task.map((message, index) => ({ message, timestamp: NOW - 5_000 - index })) }
  })
}

const deps = {
  ecs: new ECSClient({}),
  logs: new CloudWatchLogsClient({}),
  cluster: 'quiver-sanitize',
  auditGroup: 'audit-group',
  now: () => NOW,
}

describe('progress line reading (QVR-256 slice 6)', () => {
  it('reads the latest phase line and ignores everything else', () => {
    const events = [
      { message: progressLine({ table: 'old_table', rows_done: 1 }), timestamp: NOW - 90_000 },
      {
        message: progressLine({
          table: 'cdr_patient',
          rows_done: 500,
          rows_total: 2000,
          rows_per_s: 120.5,
          worker: 2,
        }),
        timestamp: NOW - 12_400,
      },
      { message: 'orphan foreign key a.b {"cleared":1}', timestamp: NOW - 10_000 },
      { message: 'not json {oops', timestamp: NOW - 9_000 },
      { message: 'no brace here', timestamp: NOW - 8_000 },
      { message: 'x "string"', timestamp: NOW - 7_000 },
    ]
    expect(progressOf(events, NOW)).toEqual({
      phase: 'remap',
      event: 'phase.progress',
      table: 'cdr_patient',
      rows_done: 500,
      rows_total: 2000,
      rows_per_s: 120.5,
      worker: 2,
      age_s: 12,
    })
    expect(progressOf([], NOW)).toBeNull()
  })

  it('keeps a value out: a table that is not a schema name, an unknown phase, a bad number', () => {
    const line = progressOf(
      [
        {
          message: progressLine({ table: 'Jane Doe', rows_done: 'many', rows_per_s: Number.NaN }),
          timestamp: NOW,
        },
      ],
      NOW,
    )
    expect(line).toMatchObject({ table: null, rows_done: null, rows_per_s: null })
    expect(JSON.stringify(line)).not.toContain('Jane')
    const unknown = `x {"phase":"Jane Doe"}`
    expect(progressOf([{ message: unknown, timestamp: NOW }], NOW)).toBeNull()
    expect(progressOf([{ message: progressLine({ event: 'Jane' }) }], NOW)?.event).toBeNull()
    expect(progressOf([{ message: progressLine({}) }], NOW)?.age_s).toBe(0)
  })

  it('names the task log from the task definition, with no environment variable', () => {
    const definition: TaskDefinition = {
      containerDefinitions: [
        { name: 'other' },
        {
          name: 'sanitize',
          logConfiguration: {
            logDriver: 'awslogs' as const,
            options: { 'awslogs-group': '/aws/ecs/x', 'awslogs-stream-prefix': 'sanitize' },
          },
        },
      ],
    }
    expect(logLocation(definition, TASK)).toEqual({
      group: '/aws/ecs/x',
      stream: 'sanitize/sanitize/0123abcd',
    })
    expect(logLocation(undefined, TASK)).toBeNull()
    expect(logLocation({ containerDefinitions: [{ name: 'a' }] }, TASK)).toBeNull()
  })
})

describe('operator status (QVR-256 slice 6)', () => {
  beforeEach(() => {
    ecsMock.reset()
    logsMock.reset()
    ecsMock.on(DescribeTaskDefinitionCommand).resolves({
      taskDefinition: {
        containerDefinitions: [
          {
            name: 'sanitize',
            logConfiguration: {
              logDriver: 'awslogs',
              options: {
                'awslogs-group': '/aws/ecs/quiver-sanitize',
                'awslogs-stream-prefix': 'sanitize',
              },
            },
          },
        ],
      },
    })
  })

  it('reports a running task with its latest progress line and the age of that line', async () => {
    setTask('RUNNING')
    setLogs(
      [progressLine({ table: 'cdr_patient', rows_done: 10, rows_total: 40 })],
      ['{"event":"run.start","run_id":"x"}'],
    )
    const status = await runStatus(deps, RUN_ID)
    expect(status).toMatchObject({
      run_id: RUN_ID,
      task: 'running',
      started: true,
      outcome: null,
      progress: { phase: 'remap', table: 'cdr_patient', rows_done: 10, rows_total: 40, age_s: 5 },
    })
    const reads = logsMock.commandCalls(GetLogEventsCommand).map((call) => call.args[0].input)
    expect(reads).toContainEqual(
      expect.objectContaining({
        logGroupName: '/aws/ecs/quiver-sanitize',
        logStreamName: 'sanitize/sanitize/0123abcd',
        startFromHead: false,
      }),
    )
    expect(reads).toContainEqual(
      expect.objectContaining({ logGroupName: 'audit-group', logStreamName: `run/${RUN_ID}` }),
    )
  })

  it('reports a finished run from its audit line, and reads no task log', async () => {
    setTask('STOPPED')
    setLogs([], ['{"event":"run.start"}', 'not json', '{"event":"run.final","outcome":"success"}'])
    const status = await runStatus(deps, RUN_ID)
    expect(status).toMatchObject({
      task: 'stopped',
      started: true,
      outcome: 'success',
      progress: null,
    })
    expect(logsMock.commandCalls(GetLogEventsCommand)).toHaveLength(1)
  })

  it('reports a run with no stream yet, and a task with no definition or log setting', async () => {
    setTask('RUNNING')
    setLogs([], 'missing')
    expect(await runStatus(deps, RUN_ID)).toMatchObject({ started: false, progress: null })
    ecsMock.on(DescribeTaskDefinitionCommand).resolves({ taskDefinition: undefined })
    setLogs([progressLine({})], [])
    expect((await runStatus(deps, RUN_ID)).progress).toBeNull()
    ecsMock.on(DescribeTasksCommand).resolves({
      tasks: [
        {
          taskArn: TASK,
          lastStatus: 'RUNNING',
          taskDefinitionArn: '',
          tags: [{ key: 'quiver:run-id', value: RUN_ID }],
        },
      ],
      failures: [],
    })
    expect((await runStatus(deps, RUN_ID)).progress).toBeNull()
    ecsMock.on(ListTasksCommand).resolves({ taskArns: [] })
    expect(await runStatus(deps, RUN_ID)).toMatchObject({ task: 'none', progress: null })
  })

  it('refuses a bad run id, a failed task lookup and a log read that is denied', async () => {
    await expect(runStatus(deps, 'nope')).rejects.toThrow(/run id/)
    ecsMock.on(ListTasksCommand).rejects(new Error('denied'))
    await expect(runStatus(deps, RUN_ID)).rejects.toThrow(/cannot list the task/)
    setTask('RUNNING')
    logsMock.on(GetLogEventsCommand).rejects(new Error('denied'))
    await expect(runStatus(deps, RUN_ID)).rejects.toThrow('denied')
  })

  it('uses the real clock when none is given', async () => {
    setTask('RUNNING')
    setLogs([progressLine({})], [])
    const { now: _now, ...rest } = deps
    const status = await runStatus(rest, RUN_ID)
    expect(status.progress?.age_s).toBe(0)
  })
})
