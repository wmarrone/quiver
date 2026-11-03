import { readFileSync } from 'node:fs'
import { ListTasksCommand, type ECSClient, type RunTaskCommand } from '@aws-sdk/client-ecs'
import { describe, expect, it } from 'vitest'
import {
  FIXTURE_COMMIT,
  FIXTURE_DIGEST,
  FIXTURE_TAG,
  fixtureSteadyText,
} from './pin/deployedReleaseFixture.js'
import { evaluatePin } from './pin/pinCheck.js'
import { PinLookupError } from './pin/pinClients.js'
import { generateRunId, startRun, type StartInput } from './start.js'

function passingPin(): Pick<StartInput, 'resolvePin' | 'audit'> {
  const decision = evaluatePin({
    describedRevision: '12',
    describedImage: `registry.example/quiver-sanitize@${FIXTURE_DIGEST}`,
    parameterText: fixtureSteadyText(),
    imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
    imageLookup: 'found',
  })
  return {
    resolvePin: async () => ({ decision }),
    audit: { write: async () => undefined },
  }
}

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
      ...passingPin(),
    })
    const input = sent[0] as {
      taskDefinition?: string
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
    expect(input.taskDefinition).toBe('quiver-sanitize:12')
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
        ...passingPin(),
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
        ...passingPin(),
      }),
    ).rejects.toThrow(/already live/)
    expect(sent).toEqual(['ListTasksCommand'])
  })

  it('writes start.check as lookup_failed when the pin read throws and does not call RunTask', async () => {
    for (const error of [new Error('pin read failed'), new PinLookupError()]) {
      const sent: string[] = []
      const lines: unknown[] = []
      await expect(
        startRun({
          ecs: {
            send: async (command: object) => {
              sent.push(command.constructor.name)
              return { taskArns: [] }
            },
          } as unknown as ECSClient,
          cluster: 'quiver-sanitize',
          taskDefinition: 'quiver-sanitize',
          subnets: ['subnet-a'],
          securityGroups: ['sg-a'],
          operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
          now: new Date('2026-10-28T12:00:00Z'),
          resolvePin: async () => {
            throw error
          },
          audit: {
            write: async (_stream, line) => {
              lines.push(line)
            },
          },
        }),
      ).rejects.toThrow(/lookup_failed/)
      expect(sent).toEqual(['ListTasksCommand'])
      expect(lines[0]).toMatchObject({ event: 'start.check', reason: 'lookup_failed' })
    }
  })

  it('writes start.check and does not call RunTask when the pin refuses', async () => {
    const sent: string[] = []
    const lines: unknown[] = []
    const ecs = {
      send: async (command: object) => {
        sent.push(command.constructor.name)
        return { taskArns: [] }
      },
    }
    const decision = evaluatePin({
      describedRevision: '1',
      describedImage: `registry.example/quiver-sanitize@sha256:${'0'.repeat(64)}`,
      parameterText: fixtureSteadyText(),
      imageTags: null,
      imageLookup: 'skipped',
    })
    await expect(
      startRun({
        ecs: ecs as unknown as ECSClient,
        cluster: 'quiver-sanitize',
        subnets: ['subnet-a'],
        securityGroups: ['sg-a'],
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        now: new Date('2026-10-28T12:00:00Z'),
        resolvePin: async () => ({ decision }),
        audit: {
          write: async (stream, line) => {
            lines.push({ stream, line })
          },
        },
      }),
    ).rejects.toThrow(/pin_missing/)
    expect(sent).toEqual(['ListTasksCommand'])
    expect(lines).toHaveLength(1)
    const written = lines[0] as { stream: string; line: { event: string; reason: string } }
    expect(written.stream).toMatch(/^start\/20261028-[0-9a-f]{8}$/)
    expect(written.line).toMatchObject({ event: 'start.check', reason: 'pin_missing' })
  })

  it('refuses audit_failed and does not call RunTask when start.check cannot be written', async () => {
    const sent: string[] = []
    const ecs = {
      send: async (command: object) => {
        sent.push(command.constructor.name)
        return { taskArns: [] }
      },
    }
    await expect(
      startRun({
        ecs: ecs as unknown as ECSClient,
        cluster: 'quiver-sanitize',
        subnets: ['subnet-a'],
        securityGroups: ['sg-a'],
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        now: new Date('2026-10-28T12:00:00Z'),
        ...passingPin(),
        audit: {
          write: async () => {
            throw new Error('logs down')
          },
        },
      }),
    ).rejects.toThrow(/audit_failed/)
    expect(sent).toEqual(['ListTasksCommand'])
  })

  it('has no flag or environment value that skips the check or changes the wait', () => {
    const start = readFileSync(new URL('./start.ts', import.meta.url), 'utf8')
    const cli = readFileSync(new URL('./cli.ts', import.meta.url), 'utf8')
    expect(start.includes('ROLLOUT_')).toBe(false)
    expect(start.includes('--skip')).toBe(false)
    expect(cli.includes('ROLLOUT_')).toBe(false)
    expect(cli.includes('skip-pin')).toBe(false)
  })

  it('refuses a foreign task definition, parameter, repository, or document path and does not call RunTask', async () => {
    const names = [
      ['SANITIZE_TASK_DEFINITION', 'other-family'],
      ['SANITIZE_DEPLOYED_RELEASE_PARAMETER', 'other-parameter'],
      ['SANITIZE_ECR_REPOSITORY', 'other-repository'],
      ['SANITIZE_IMAGE_COMMIT', '/tmp/image-commit'],
    ] as const
    for (const [name, value] of names) {
      const previous = process.env[name]
      process.env[name] = value
      const sent: string[] = []
      try {
        await expect(
          startRun({
            ecs: {
              send: async (command: object) => {
                sent.push(command.constructor.name)
                return { taskArns: [] }
              },
            } as unknown as ECSClient,
            cluster: 'quiver-sanitize',
            taskDefinition: 'quiver-sanitize',
            subnets: ['subnet-a'],
            securityGroups: ['sg-a'],
            operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
            now: new Date('2026-10-28T12:00:00Z'),
            ...passingPin(),
          }),
        ).rejects.toThrow(/pin_unresolved/)
        expect(sent).toEqual(['ListTasksCommand'])
      } finally {
        if (previous === undefined) delete process.env[name]
        else process.env[name] = previous
      }
    }
  })

  it('refuses a deploying parameter and does not call RunTask', async () => {
    const sent: string[] = []
    let now = 0
    const decision = evaluatePin({
      describedRevision: '12',
      describedImage: `registry.example/quiver-sanitize@${FIXTURE_DIGEST}`,
      parameterText: fixtureSteadyText('deploying'),
      imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
      imageLookup: 'found',
    })
    await expect(
      startRun({
        ecs: {
          send: async (command: object) => {
            sent.push(command.constructor.name)
            return { taskArns: [] }
          },
        } as unknown as ECSClient,
        cluster: 'quiver-sanitize',
        taskDefinition: 'quiver-sanitize',
        subnets: ['subnet-a'],
        securityGroups: ['sg-a'],
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        now: new Date('2026-10-28T12:00:00Z'),
        clock: {
          now: () => now,
          sleep: async (ms) => {
            now += ms
          },
        },
        resolvePin: async () => ({ decision }),
        audit: { write: async () => undefined },
      }),
    ).rejects.toThrow(/api_deploying/)
    expect(sent).toEqual(['ListTasksCommand'])
  })
})
