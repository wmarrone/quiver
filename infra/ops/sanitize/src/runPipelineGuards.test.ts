import { RestoreDBClusterToPointInTimeCommand } from '@aws-sdk/client-rds'
import { describe, expect, it } from 'vitest'
import { fixtureAudit, fixtureClients, runWritableFixture } from './pipelineFixture.js'

function restores(): number {
  return fixtureClients.rds?.commandCalls(RestoreDBClusterToPointInTimeCommand).length ?? 0
}

describe('the task refuses a second run before it calls the clone API (QVR-121 B4, Q1/Q2)', () => {
  it('refuses when another run task is live', async () => {
    await expect(
      runWritableFixture(undefined, undefined, {
        otherTasks: ['arn:aws:ecs:us-east-2:1:task/quiver-sanitize/other'],
      }),
    ).rejects.toThrow(/another sanitize run task is live/)
    expect(restores()).toBe(0)
    expect(fixtureAudit.map((entry) => entry.line.event)).toEqual([
      'run.check',
      'run.start',
      'run.final',
    ])
    expect(fixtureAudit.at(-1)?.line).toMatchObject({ outcome: 'failed', teardown: 'none' })
  })

  it('does not count its own task as another run', async () => {
    await runWritableFixture('gate')
    expect(restores()).toBe(1)
  })

  it('refuses when its own task metadata cannot be read', async () => {
    await expect(runWritableFixture(undefined, undefined, { metadataFail: true })).rejects.toThrow(
      /cannot read the ECS task metadata/,
    )
    expect(restores()).toBe(0)
  })
})
