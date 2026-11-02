import { ECSClient, ListTasksCommand } from '@aws-sdk/client-ecs'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  assertNoLiveRun,
  assertSoleRunTask,
  liveRunTasks,
  readTaskIdentity,
  RUN_STARTED_BY,
  type MetadataFetch,
} from './liveRuns.js'

const ecsMock = mockClient(ECSClient)
const SELF = 'arn:aws:ecs:us-east-2:1:task/quiver-sanitize/self'
const OTHER = 'arn:aws:ecs:us-east-2:1:task/quiver-sanitize/other'

beforeEach(() => ecsMock.reset())

describe('one live run (QVR-121 B4, Q1)', () => {
  it('lists run tasks by their label, desired RUNNING, across pages', async () => {
    ecsMock
      .on(ListTasksCommand)
      .resolvesOnce({ taskArns: [SELF], nextToken: 'more' })
      .resolvesOnce({ taskArns: [OTHER] })
    expect(await liveRunTasks(new ECSClient({}), 'quiver-sanitize')).toEqual([SELF, OTHER])
    const calls = ecsMock.commandCalls(ListTasksCommand)
    expect(calls[0]?.args[0].input).toMatchObject({
      cluster: 'quiver-sanitize',
      startedBy: RUN_STARTED_BY,
      desiredStatus: 'RUNNING',
    })
    expect(calls[1]?.args[0].input.nextToken).toBe('more')
  })

  it('start refuses when any run task is live and passes when none is', async () => {
    ecsMock.on(ListTasksCommand).resolves({ taskArns: [OTHER] })
    await expect(assertNoLiveRun(new ECSClient({}), 'quiver-sanitize')).rejects.toThrow(
      /already live/,
    )
    ecsMock.reset()
    ecsMock.on(ListTasksCommand).resolves({})
    await expect(assertNoLiveRun(new ECSClient({}), 'quiver-sanitize')).resolves.toBeUndefined()
  })

  it('the task ignores its own ARN and refuses on any other run task', async () => {
    const self = { cluster: 'quiver-sanitize', taskArn: SELF }
    ecsMock.on(ListTasksCommand).resolves({ taskArns: [SELF] })
    await expect(assertSoleRunTask(new ECSClient({}), self)).resolves.toBeUndefined()
    ecsMock.reset()
    ecsMock.on(ListTasksCommand).resolves({ taskArns: [SELF, OTHER] })
    await expect(assertSoleRunTask(new ECSClient({}), self)).rejects.toThrow(/another sanitize run/)
    ecsMock.reset()
    ecsMock.on(ListTasksCommand).resolves({ taskArns: [OTHER] })
    await expect(assertSoleRunTask(new ECSClient({}), self)).rejects.toThrow(/another sanitize run/)
  })
})

describe('task identity from the container metadata (QVR-121 B4)', () => {
  const env = { ECS_CONTAINER_METADATA_URI_V4: 'http://169.254.170.2/v4/abc' }
  const answer =
    (body: unknown, ok = true): MetadataFetch =>
    async () => ({ ok, json: async () => body })

  it('reads the cluster and task ARN from the task endpoint', async () => {
    let url = ''
    const get: MetadataFetch = async (requested) => {
      url = requested
      return { ok: true, json: async () => ({ Cluster: 'quiver-sanitize', TaskARN: SELF }) }
    }
    expect(await readTaskIdentity(env, get)).toEqual({ cluster: 'quiver-sanitize', taskArn: SELF })
    expect(url).toBe('http://169.254.170.2/v4/abc/task')
  })

  it.each([
    ['no endpoint in the environment', {}, answer({})],
    ['a failed response', env, answer({}, false)],
    ['a body without the task ARN', env, answer({ Cluster: 'c' })],
    ['a body without the cluster', env, answer({ TaskARN: SELF })],
    ['an empty cluster', env, answer({ Cluster: '', TaskARN: SELF })],
    ['an empty task ARN', env, answer({ Cluster: 'c', TaskARN: '' })],
    [
      'a request that throws',
      env,
      (async () => {
        throw new Error('connection refused')
      }) as MetadataFetch,
    ],
  ])('refuses with %s', async (_label, environment, get) => {
    await expect(readTaskIdentity(environment, get)).rejects.toThrow(
      /cannot read the ECS task metadata/,
    )
  })

  it('uses the global fetch by default', async () => {
    await expect(readTaskIdentity({})).rejects.toThrow(/cannot read/)
  })
})
