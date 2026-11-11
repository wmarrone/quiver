import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  evaluatePlan,
  formatGuardFailure,
  guardSurfaces,
  laggingDigest,
  liveRunDigest,
} from './sanitizePlanGuard.js'

const REAL = `sha256:${'b'.repeat(64)}`
const RUN = 'aws_ecs_task_definition.sanitize'
const REAPER = 'aws_ecs_task_definition.sanitize_reaper'

function load(): Record<string, unknown> {
  return JSON.parse(
    readFileSync(new URL('./fixtures/first-pin.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>
}

function find(plan: Record<string, unknown>, address: string): Record<string, unknown> {
  const resources = plan.resource_changes as Record<string, unknown>[]
  const found = resources.find((item) => item.address === address)
  if (!found) throw new Error(address)
  return found
}

function body(change: Record<string, unknown>, side: 'before' | 'after'): Record<string, unknown> {
  return (change.change as { before: Record<string, unknown>; after: Record<string, unknown> })[
    side
  ]
}

function containers(
  plan: Record<string, unknown>,
  address: string,
  side: 'before' | 'after',
): Record<string, unknown>[] {
  return JSON.parse(String(body(find(plan, address), side).container_definitions)) as Record<
    string,
    unknown
  >[]
}

function saveContainers(
  plan: Record<string, unknown>,
  address: string,
  side: 'before' | 'after',
  value: Record<string, unknown>[],
): void {
  body(find(plan, address), side).container_definitions = JSON.stringify(value)
}

function writeAttr(
  plan: Record<string, unknown>,
  address: string,
  side: 'before' | 'after',
  key: string,
  value: string | null | undefined,
): void {
  const target = body(find(plan, address), side)
  if (value === undefined) delete target[key]
  else target[key] = value
}

describe('task definition unset attributes', () => {
  it('treats null, missing, and empty ipc_mode and pid_mode as unset on both families', () => {
    const plan = load()
    writeAttr(plan, RUN, 'before', 'ipc_mode', '')
    writeAttr(plan, RUN, 'after', 'ipc_mode', null)
    writeAttr(plan, RUN, 'before', 'pid_mode', undefined)
    writeAttr(plan, RUN, 'after', 'pid_mode', '')
    writeAttr(plan, REAPER, 'before', 'ipc_mode', null)
    writeAttr(plan, REAPER, 'after', 'ipc_mode', undefined)
    writeAttr(plan, REAPER, 'before', 'pid_mode', '')
    writeAttr(plan, REAPER, 'after', 'pid_mode', null)
    expect(evaluatePlan(plan, REAL)).toEqual({ ok: true, apply: true })
  })

  it('rejects a real ipc_mode or pid_mode and names every drifted path', () => {
    const sanitize = load()
    writeAttr(sanitize, RUN, 'before', 'ipc_mode', '')
    writeAttr(sanitize, RUN, 'after', 'ipc_mode', 'host')
    expect(evaluatePlan(sanitize, REAL)).toMatchObject({
      ok: false,
      reason: 'attribute_changed',
      address: RUN,
      path: 'ipc_mode',
    })

    const reaper = load()
    writeAttr(reaper, REAPER, 'before', 'pid_mode', '')
    writeAttr(reaper, REAPER, 'after', 'pid_mode', 'host')
    expect(evaluatePlan(reaper, REAL)).toMatchObject({
      ok: false,
      reason: 'attribute_changed',
      address: REAPER,
      path: 'pid_mode',
    })

    const cleared = load()
    writeAttr(cleared, RUN, 'before', 'ipc_mode', 'host')
    writeAttr(cleared, RUN, 'after', 'ipc_mode', '')
    expect(evaluatePlan(cleared, REAL)).toMatchObject({
      reason: 'attribute_changed',
      address: RUN,
      path: 'ipc_mode',
    })

    const both = load()
    writeAttr(both, RUN, 'before', 'pid_mode', '')
    writeAttr(both, RUN, 'after', 'pid_mode', 'task')
    writeAttr(both, RUN, 'before', 'ipc_mode', null)
    writeAttr(both, RUN, 'after', 'ipc_mode', 'host')
    expect(evaluatePlan(both, REAL)).toMatchObject({
      reason: 'attribute_changed',
      address: RUN,
      path: 'ipc_mode,pid_mode',
    })

    const nested = load()
    body(find(nested, REAPER), 'before').tags = { Name: '' }
    body(find(nested, REAPER), 'after').tags = { Name: null }
    expect(evaluatePlan(nested, REAL)).toMatchObject({
      reason: 'attribute_changed',
      address: REAPER,
      path: 'tags.Name',
    })
  })

  it('treats empty container arrays as unset and still rejects a real mount or port', () => {
    const plan = load()
    for (const address of [RUN, REAPER]) {
      const before = containers(plan, address, 'before')
      before[0].mountPoints = []
      before[0].portMappings = []
      before[0].systemControls = []
      before[0].volumesFrom = []
      before[0].user = ''
      saveContainers(plan, address, 'before', before)
      const after = containers(plan, address, 'after')
      after[0].user = null
      saveContainers(plan, address, 'after', after)
    }
    expect(evaluatePlan(plan, REAL)).toEqual({ ok: true, apply: true })

    const ports = load()
    const run = containers(ports, RUN, 'before')
    run[0].portMappings = [{ containerPort: 80 }]
    saveContainers(ports, RUN, 'before', run)
    expect(evaluatePlan(ports, REAL)).toMatchObject({
      reason: 'container_changed',
      address: RUN,
      path: 'container_definitions',
    })

    const mounts = load()
    const reaper = containers(mounts, REAPER, 'after')
    reaper[0].mountPoints = [{ sourceVolume: 'data' }]
    saveContainers(mounts, REAPER, 'after', reaper)
    expect(evaluatePlan(mounts, REAL)).toMatchObject({
      reason: 'container_changed',
      address: REAPER,
      path: 'container_definitions',
    })

    const user = load()
    const named = containers(user, REAPER, 'before')
    named[0].user = ''
    saveContainers(user, REAPER, 'before', named)
    const namedAfter = containers(user, REAPER, 'after')
    namedAfter[0].user = 'host'
    saveContainers(user, REAPER, 'after', namedAfter)
    expect(evaluatePlan(user, REAL)).toMatchObject({
      reason: 'container_changed',
      address: REAPER,
    })
  })

  it('reads an object schedule target and a no-op whose before is missing', () => {
    const third = `sha256:${'c'.repeat(64)}`
    const image = `registry.example/quiver-sanitize@${third}`
    const plan = {
      resource_changes: [
        { address: 'aws_ecs_cluster.sanitize', change: { actions: ['no-op'], before: {} } },
        {
          address: RUN,
          change: { before: { container_definitions: 1, revision: 4 } },
        },
        {
          address: REAPER,
          change: {
            actions: ['no-op'],
            before: null,
            after: {
              container_definitions: JSON.stringify([{ image }]),
            },
          },
        },
        {
          address: 'aws_scheduler_schedule.reaper',
          change: {
            before: {
              state: 1,
              target: { ecs_parameters: { task_definition_arn: 1 } },
            },
          },
        },
        {
          address: 'aws_cloudwatch_metric_alarm.reap_heartbeat',
          change: { before: { actions_enabled: 'yes' } },
        },
      ],
    }
    expect(liveRunDigest(plan)).toBeNull()
    expect(laggingDigest({}, REAL)).toBeNull()
    expect(laggingDigest(plan, REAL)).toBe(third)
    const text = formatGuardFailure(guardSurfaces(plan, 'c'.repeat(40), null))
    expect(text).toContain('schedule_target absent')
    expect(text).toContain('schedule_state absent')
    expect(text).toContain('heartbeat_actions_enabled absent')
    expect(text).toContain('run_revision 4')

    const unreadable = {
      resource_changes: [
        {
          address: RUN,
          change: {
            before: {
              container_definitions: JSON.stringify([
                { image: 'registry.example/quiver-sanitize:latest' },
              ]),
            },
          },
        },
        {
          address: 'aws_scheduler_schedule.reaper',
          change: { before: { target: null } },
        },
      ],
    }
    expect(guardSurfaces(unreadable, 'c'.repeat(40), null)).toMatchObject({
      runDigest: null,
      scheduleTarget: null,
    })
  })
})
