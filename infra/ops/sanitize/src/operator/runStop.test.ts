import {
  DescribeTasksCommand,
  ECSClient,
  ListTasksCommand,
  StopTaskCommand,
} from '@aws-sdk/client-ecs'
import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts'
import { mockClient } from 'aws-sdk-client-mock'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AuditSink } from '../audit/auditRecord.js'
import { stopRun } from './runStop.js'

const RUN_ID = '20261028-abcd1234'
const TASK = 'arn:aws:ecs:us-east-2:1:task/quiver-sanitize/abc'
const FAMILY = 'arn:aws:ecs:us-east-2:1:task-definition/quiver-sanitize:7'
const OPERATOR = 'arn:aws:sts::1:assumed-role/sanitize-operator/session'

const ecsMock = mockClient(ECSClient)
const stsMock = mockClient(STSClient)

type Written = { stream: string; line: Record<string, unknown> }

function recorder(failOn?: string): { audit: AuditSink; written: Written[]; order: string[] } {
  const written: Written[] = []
  const order: string[] = []
  const audit: AuditSink = {
    write: async (stream, line) => {
      if (failOn !== undefined && line.event === failOn) throw new Error('audit down')
      order.push(String(line.event))
      written.push({ stream, line })
    },
  }
  return { audit, written, order }
}

function describeTask(tags: Array<{ key: string; value: string }>, lastStatus = 'RUNNING'): void {
  ecsMock.on(ListTasksCommand).resolves({ taskArns: [TASK] })
  ecsMock.on(DescribeTasksCommand).resolves({
    tasks: [{ taskArn: TASK, taskDefinitionArn: FAMILY, lastStatus, tags }],
    failures: [],
  })
}

const TAGGED = [
  { key: 'quiver:sanitize-run', value: 'true' },
  { key: 'quiver:run-id', value: RUN_ID },
]

function deps(audit: AuditSink) {
  return {
    ecs: new ECSClient({}),
    sts: new STSClient({}),
    audit,
    cluster: 'quiver-sanitize',
    now: () => 1_800_000_000_500,
  }
}

describe('operator stop (QVR-256 slice 6)', () => {
  beforeEach(() => {
    ecsMock.reset()
    stsMock.reset()
    stsMock.on(GetCallerIdentityCommand).resolves({ Arn: OPERATOR })
    ecsMock.on(StopTaskCommand).resolves({})
  })

  it('writes the intent first, then stops the tagged task with the fixed reason, then the outcome', async () => {
    describeTask(TAGGED)
    const { audit, written, order } = recorder()
    const seen: string[] = []
    ecsMock.on(StopTaskCommand).callsFake(() => {
      seen.push(...order)
      return {}
    })
    const result = await stopRun(deps(audit), RUN_ID)
    expect(result.taskArn).toBe(TASK)
    // The intent was already on record when StopTask ran.
    expect(seen).toEqual(['stop.intent'])
    expect(order).toEqual(['stop.intent', 'stop.outcome'])
    expect(written[0]?.stream).toBe(`stop/${RUN_ID}/1800000000`)
    expect(written[0]?.line).toMatchObject({ operator_arn: OPERATOR, run_id: RUN_ID })
    expect(written[1]?.line).toMatchObject({ outcome: 'stopped' })
    expect(ecsMock.commandCalls(StopTaskCommand)[0]?.args[0].input).toEqual({
      cluster: 'quiver-sanitize',
      task: TASK,
      reason: 'operator-stop',
    })
  })

  it('refuses a task that lacks the run tag, before any record or StopTask', async () => {
    describeTask([{ key: 'quiver:run-id', value: RUN_ID }])
    const { audit, written } = recorder()
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow(/without the run tag/)
    expect(written).toEqual([])
    expect(ecsMock.commandCalls(StopTaskCommand)).toHaveLength(0)
    describeTask([
      { key: 'quiver:sanitize-run', value: 'false' },
      { key: 'quiver:run-id', value: RUN_ID },
    ])
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow(/without the run tag/)
    expect(ecsMock.commandCalls(StopTaskCommand)).toHaveLength(0)
  })

  it('does not stop when the intent cannot be recorded', async () => {
    describeTask(TAGGED)
    const { audit } = recorder('stop.intent')
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow('audit down')
    expect(ecsMock.commandCalls(StopTaskCommand)).toHaveLength(0)
  })

  it('still reports a stop when only the outcome record fails', async () => {
    describeTask(TAGGED)
    const { audit, order } = recorder('stop.outcome')
    await expect(stopRun(deps(audit), RUN_ID)).resolves.toEqual({ taskArn: TASK })
    expect(order).toEqual(['stop.intent'])
  })

  it('records a failed stop and rethrows the ECS error', async () => {
    describeTask(TAGGED)
    ecsMock.on(StopTaskCommand).rejects(new Error('denied'))
    const { audit, written } = recorder()
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow('denied')
    expect(written.map((entry) => entry.line.event)).toEqual(['stop.intent', 'stop.outcome'])
    expect(written[1]?.line).toMatchObject({ outcome: 'failed' })
  })

  it('refuses a bad run id, a missing or stopped task, a failed lookup and an unnamed caller', async () => {
    const { audit, written } = recorder()
    await expect(stopRun(deps(audit), 'nope')).rejects.toThrow(/run id/)
    ecsMock.on(ListTasksCommand).resolves({ taskArns: [] })
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow(/no task for that run/)
    describeTask(TAGGED, 'STOPPED')
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow(/no task for that run/)
    ecsMock.on(ListTasksCommand).rejects(new Error('denied'))
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow(/cannot list the task/)
    describeTask(TAGGED)
    stsMock.on(GetCallerIdentityCommand).resolves({})
    await expect(stopRun(deps(audit), RUN_ID)).rejects.toThrow(/cannot name the caller/)
    expect(written).toEqual([])
    expect(ecsMock.commandCalls(StopTaskCommand)).toHaveLength(0)
  })

  it('uses the real clock when none is given', async () => {
    describeTask(TAGGED)
    const { audit, written } = recorder()
    const { now: _now, ...rest } = deps(audit)
    await stopRun(rest, RUN_ID)
    expect(written[0]?.stream).toMatch(new RegExp(`^stop/${RUN_ID}/\\d+$`))
  })
})
