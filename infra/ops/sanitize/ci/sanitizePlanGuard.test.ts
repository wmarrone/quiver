import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SENTINEL_DIGEST } from '../src/pin/targets.js'
import {
  COMPUTED_TASK_ATTRIBUTES,
  evaluatePlan,
  formatGuardFailure,
  guardSurfaces,
  liveRunDigest,
  type GuardResult,
} from './sanitizePlanGuard.js'

const REAL = `sha256:${'b'.repeat(64)}`
const THIRD = `sha256:${'c'.repeat(64)}`
const REPO = 'registry.example/quiver-sanitize'

function load(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >
}

function resources(plan: Record<string, unknown>): Record<string, unknown>[] {
  return plan.resource_changes as Record<string, unknown>[]
}

function find(plan: Record<string, unknown>, address: string): Record<string, unknown> {
  const found = resources(plan).find((item) => item.address === address)
  if (!found) throw new Error(address)
  return found
}

function body(change: Record<string, unknown>, side: 'before' | 'after'): Record<string, unknown> {
  return (change.change as { before: Record<string, unknown>; after: Record<string, unknown> })[
    side
  ]
}

function setImage(
  change: Record<string, unknown>,
  side: 'before' | 'after',
  reference: string,
): void {
  const target = body(change, side)
  const containers = JSON.parse(String(target.container_definitions)) as { image: string }[]
  containers[0].image = reference
  target.container_definitions = JSON.stringify(containers)
}

describe('evaluatePlan', () => {
  it('accepts the scrubbed first pin and ignores no-ops, data reads, and outputs', () => {
    const plan = load('first-pin.json')
    const result = evaluatePlan(plan, REAL)
    expect(result).toEqual({ ok: true, apply: true })
    const differing = new Set<string>()
    for (const address of [
      'aws_ecs_task_definition.sanitize',
      'aws_ecs_task_definition.sanitize_reaper',
    ]) {
      const change = find(plan, address).change as {
        before: Record<string, unknown>
        after: Record<string, unknown>
      }
      for (const key of Object.keys(change.after)) {
        if (JSON.stringify(change.before[key]) !== JSON.stringify(change.after[key]))
          differing.add(key)
      }
    }
    differing.delete('container_definitions')
    for (const key of differing) expect(COMPUTED_TASK_ATTRIBUTES).toContain(key)
    expect(COMPUTED_TASK_ATTRIBUTES).toEqual(['arn', 'id', 'revision', 'arn_without_revision'])
  })

  it('accepts a later pin that moves both families from the same prior real digest', () => {
    const plan = load('real-to-real.json')
    expect(evaluatePlan(plan, REAL)).toEqual({ ok: true, apply: true })

    const split = load('real-to-real.json')
    setImage(
      find(split, 'aws_ecs_task_definition.sanitize_reaper'),
      'before',
      `${REPO}@sha256:${'d'.repeat(64)}`,
    )
    expect(evaluatePlan(split, REAL)).toMatchObject({ reason: 'split_real' })

    const resume = load('real-to-real.json')
    const done = find(resume, 'aws_ecs_task_definition.sanitize')
    ;(done.change as { actions: string[] }).actions = ['no-op']
    setImage(done, 'before', `${REPO}@${REAL}`)
    setImage(done, 'after', `${REPO}@${REAL}`)
    expect(evaluatePlan(resume, REAL)).toEqual({ ok: true, apply: true })
    body(find(resume, 'aws_scheduler_schedule.reaper'), 'after').state = 'DISABLED'
    expect(evaluatePlan(resume, REAL)).toMatchObject({ reason: 'schedule_off' })

    const oneFamily = load('real-to-real.json')
    const reaper = find(oneFamily, 'aws_ecs_task_definition.sanitize_reaper')
    ;(reaper.change as { actions: string[]; before: unknown }).actions = ['no-op']
    ;(reaper.change as { before: unknown }).before = structuredClone(body(reaper, 'before'))
    expect(evaluatePlan(oneFamily, REAL)).toMatchObject({ reason: 'third_digest' })

    const scheduleOff = load('real-to-real.json')
    body(find(scheduleOff, 'aws_scheduler_schedule.reaper'), 'after').state = 'DISABLED'
    expect(evaluatePlan(scheduleOff, REAL)).toMatchObject({ reason: 'schedule_off' })
    const scheduleWasOff = load('real-to-real.json')
    body(find(scheduleWasOff, 'aws_scheduler_schedule.reaper'), 'before').state = 'DISABLED'
    expect(evaluatePlan(scheduleWasOff, REAL)).toMatchObject({ reason: 'schedule_off' })

    const alarmBefore = load('real-to-real.json')
    body(
      find(alarmBefore, 'aws_cloudwatch_metric_alarm.reap_heartbeat'),
      'before',
    ).actions_enabled = false
    ;(
      find(alarmBefore, 'aws_cloudwatch_metric_alarm.reap_heartbeat').change as {
        actions: string[]
      }
    ).actions = ['update']
    expect(evaluatePlan(alarmBefore, REAL)).toMatchObject({ reason: 'alarm_off' })
    const alarmAfter = load('real-to-real.json')
    body(find(alarmAfter, 'aws_cloudwatch_metric_alarm.reap_heartbeat'), 'after').actions_enabled =
      false
    ;(
      find(alarmAfter, 'aws_cloudwatch_metric_alarm.reap_heartbeat').change as { actions: string[] }
    ).actions = ['update']
    expect(evaluatePlan(alarmAfter, REAL)).toMatchObject({ reason: 'alarm_off' })

    const stayed = load('real-to-real.json')
    const run = find(stayed, 'aws_ecs_task_definition.sanitize')
    ;(run.change as { actions: string[] }).actions = ['no-op']
    expect(evaluatePlan(stayed, REAL)).toMatchObject({ reason: 'third_digest' })

    const launch = load('real-to-real.json')
    const after = body(find(launch, 'aws_scheduler_schedule.reaper'), 'after')
    const target = after.target as { ecs_parameters: Record<string, unknown>[] }[]
    target[0].ecs_parameters[0].launch_type = 'EC2'
    expect(evaluatePlan(launch, REAL)).toMatchObject({
      reason: 'attribute_changed',
      path: 'target.0.ecs_parameters.0.launch_type',
    })
  })

  it('rejects the scrubbed plan when an IAM address changes', () => {
    const result = evaluatePlan(load('iam-diff.json'), REAL)
    expect(result).toMatchObject({
      ok: false,
      reason: 'unexpected_address',
      address: 'aws_iam_role_policy.reaper',
    })
  })

  it('rejects an unreadable prior image', () => {
    for (const reference of [
      `${REPO}:latest`,
      `registry.example/other@${REAL}`,
      `${REPO}@sha256:not-a-digest`,
    ]) {
      const plan = load('first-pin.json')
      setImage(find(plan, 'aws_ecs_task_definition.sanitize'), 'before', reference)
      expect(evaluatePlan(plan, REAL), reference).toMatchObject({
        reason: 'prior image unreadable',
      })
    }
  })

  it('rejects a deferred read, a forget, an import, a move, and a bad plan', () => {
    const deferred = load('first-pin.json')
    resources(deferred).push({
      address: 'data.aws_subnets.private',
      mode: 'data',
      change: { actions: ['read'], before: null, after: null, after_unknown: { ids: true } },
    })
    expect(evaluatePlan(deferred, REAL)).toMatchObject({ reason: 'deferred_read' })

    const forgotten = load('first-pin.json')
    resources(forgotten).push({
      address: 'aws_ecs_cluster.other',
      mode: 'managed',
      change: { actions: ['forget'], before: {}, after: null },
    })
    expect(evaluatePlan(forgotten, REAL)).toMatchObject({ reason: 'forget' })

    const imported = load('first-pin.json')
    resources(imported).push({
      address: 'aws_ecs_cluster.other',
      mode: 'managed',
      change: { actions: ['create'], before: null, after: {}, importing: {} },
    })
    expect(evaluatePlan(imported, REAL)).toMatchObject({ reason: 'import' })

    const moved = load('first-pin.json')
    resources(moved).push({
      address: 'aws_ecs_cluster.other',
      mode: 'managed',
      previous_address: 'aws_ecs_cluster.old',
      change: { actions: ['no-op'], before: {}, after: {} },
    })
    expect(evaluatePlan(moved, REAL)).toMatchObject({ reason: 'moved' })

    const movedChange = load('first-pin.json')
    const cluster = find(movedChange, 'aws_ecs_cluster.sanitize')
    cluster.previous_address = 'aws_ecs_cluster.old'
    ;(cluster.change as { actions: string[] }).actions = ['update']
    expect(evaluatePlan(movedChange, REAL)).toMatchObject({ reason: 'moved' })

    expect(evaluatePlan('{', REAL)).toMatchObject({ reason: 'unparseable' })
    expect(evaluatePlan({ format_version: '1.2' }, REAL)).toMatchObject({ reason: 'unparseable' })
    expect(evaluatePlan({ format_version: '2.0', resource_changes: [] }, REAL)).toMatchObject({
      reason: 'unknown_format',
    })
    expect(
      evaluatePlan({ format_version: '1.2', resource_changes: [], errored: true }, REAL),
    ).toMatchObject({
      reason: 'errored',
    })
    expect(evaluatePlan({ format_version: '1.2', resource_changes: [] }, REAL)).toMatchObject({
      reason: 'empty_plan',
    })
    expect(evaluatePlan(load('first-pin.json'), SENTINEL_DIGEST)).toMatchObject({
      reason: 'digest_mismatch',
    })
    expect(evaluatePlan({ format_version: '1.2', resource_changes: [{}] }, REAL)).toMatchObject({
      reason: 'unparseable',
    })
  })

  it('accepts each partial first-pin order and rejects the reverse and a split', () => {
    const base = (): Record<string, unknown> => load('first-pin.json')
    const noopFamily = (plan: Record<string, unknown>, address: string): void => {
      const change = find(plan, address)
      const after = body(change, 'after')
      ;(change.change as { actions: string[]; before: unknown }).actions = ['no-op']
      ;(change.change as { before: unknown }).before = structuredClone(after)
    }
    const runOnly = base()
    noopFamily(runOnly, 'aws_ecs_task_definition.sanitize_reaper')
    const schedule = find(runOnly, 'aws_scheduler_schedule.reaper')
    ;(schedule.change as { actions: string[]; before: unknown; after: unknown }).actions = ['no-op']
    ;(schedule.change as { before: unknown }).before = structuredClone(body(schedule, 'after'))
    const alarm = find(runOnly, 'aws_cloudwatch_metric_alarm.reap_heartbeat')
    ;(alarm.change as { actions: string[]; before: unknown }).actions = ['no-op']
    ;(alarm.change as { before: unknown }).before = structuredClone(body(alarm, 'after'))
    expect(evaluatePlan(runOnly, REAL)).toEqual({ ok: true, apply: true })

    const reaperOnly = base()
    noopFamily(reaperOnly, 'aws_ecs_task_definition.sanitize')
    const reaperAlarm = find(reaperOnly, 'aws_cloudwatch_metric_alarm.reap_heartbeat')
    ;(reaperAlarm.change as { actions: string[]; before: unknown }).actions = ['no-op']
    ;(reaperAlarm.change as { before: unknown }).before = structuredClone(
      body(reaperAlarm, 'after'),
    )
    expect(evaluatePlan(reaperOnly, REAL)).toEqual({ ok: true, apply: true })

    const scheduleOnly = base()
    noopFamily(scheduleOnly, 'aws_ecs_task_definition.sanitize')
    noopFamily(scheduleOnly, 'aws_ecs_task_definition.sanitize_reaper')
    const scheduleAlarm = find(scheduleOnly, 'aws_cloudwatch_metric_alarm.reap_heartbeat')
    ;(scheduleAlarm.change as { actions: string[]; before: unknown }).actions = ['no-op']
    ;(scheduleAlarm.change as { before: unknown }).before = structuredClone(
      body(scheduleAlarm, 'after'),
    )
    expect(evaluatePlan(scheduleOnly, REAL)).toEqual({ ok: true, apply: true })

    const alarmOnly = base()
    noopFamily(alarmOnly, 'aws_ecs_task_definition.sanitize')
    noopFamily(alarmOnly, 'aws_ecs_task_definition.sanitize_reaper')
    const alarmSchedule = find(alarmOnly, 'aws_scheduler_schedule.reaper')
    ;(alarmSchedule.change as { actions: string[]; before: unknown }).actions = ['no-op']
    ;(alarmSchedule.change as { before: unknown }).before = structuredClone(
      body(alarmSchedule, 'after'),
    )
    expect(evaluatePlan(alarmOnly, REAL)).toEqual({ ok: true, apply: true })

    const off = base()
    noopFamily(off, 'aws_ecs_task_definition.sanitize')
    noopFamily(off, 'aws_ecs_task_definition.sanitize_reaper')
    body(find(off, 'aws_scheduler_schedule.reaper'), 'before').state = 'ENABLED'
    body(find(off, 'aws_scheduler_schedule.reaper'), 'after').state = 'DISABLED'
    expect(evaluatePlan(off, REAL)).toMatchObject({ reason: 'schedule_off' })

    const alarmOff = base()
    noopFamily(alarmOff, 'aws_ecs_task_definition.sanitize')
    noopFamily(alarmOff, 'aws_ecs_task_definition.sanitize_reaper')
    body(find(alarmOff, 'aws_cloudwatch_metric_alarm.reap_heartbeat'), 'before').actions_enabled =
      true
    body(find(alarmOff, 'aws_cloudwatch_metric_alarm.reap_heartbeat'), 'after').actions_enabled =
      false
    const alarmSchedule2 = find(alarmOff, 'aws_scheduler_schedule.reaper')
    ;(alarmSchedule2.change as { actions: string[]; before: unknown }).actions = ['no-op']
    ;(alarmSchedule2.change as { before: unknown }).before = structuredClone(
      body(alarmSchedule2, 'after'),
    )
    expect(evaluatePlan(alarmOff, REAL)).toMatchObject({ reason: 'alarm_off' })

    const third = base()
    setImage(find(third, 'aws_ecs_task_definition.sanitize'), 'after', `${REPO}@${THIRD}`)
    expect(evaluatePlan(third, REAL)).toMatchObject({ reason: 'third_digest' })

    const split = base()
    noopFamily(split, 'aws_ecs_task_definition.sanitize')
    noopFamily(split, 'aws_ecs_task_definition.sanitize_reaper')
    setImage(find(split, 'aws_ecs_task_definition.sanitize'), 'before', `${REPO}@${THIRD}`)
    setImage(find(split, 'aws_ecs_task_definition.sanitize'), 'after', `${REPO}@${THIRD}`)
    setImage(
      find(split, 'aws_ecs_task_definition.sanitize_reaper'),
      'before',
      `${REPO}@sha256:${'d'.repeat(64)}`,
    )
    setImage(
      find(split, 'aws_ecs_task_definition.sanitize_reaper'),
      'after',
      `${REPO}@sha256:${'d'.repeat(64)}`,
    )
    expect(evaluatePlan(split, REAL)).toMatchObject({ reason: 'split_real' })
  })

  it('rejects a schedule or alarm attribute outside the allowlist and a container change', () => {
    const schedule = load('first-pin.json')
    body(find(schedule, 'aws_scheduler_schedule.reaper'), 'after').schedule_expression =
      'rate(1 minute)'
    expect(evaluatePlan(schedule, REAL)).toMatchObject({
      reason: 'attribute_changed',
      path: 'schedule_expression',
    })
    const task = load('first-pin.json')
    const after = body(find(task, 'aws_ecs_task_definition.sanitize'), 'after')
    const containers = JSON.parse(String(after.container_definitions)) as { command: string[] }[]
    containers[0].command = ['reap']
    after.container_definitions = JSON.stringify(containers)
    expect(evaluatePlan(task, REAL)).toMatchObject({ reason: 'container_changed' })
    const repo = load('first-pin.json')
    setImage(
      find(repo, 'aws_ecs_task_definition.sanitize'),
      'after',
      `registry.example/other@${REAL}`,
    )
    expect(evaluatePlan(repo, REAL)).toMatchObject({ reason: 'repository_changed' })
  })

  it('rejects the remaining plan shapes', () => {
    const drop = (address: string): Record<string, unknown> => {
      const plan = load('first-pin.json')
      plan.resource_changes = resources(plan).filter((item) => item.address !== address)
      return plan
    }
    expect(evaluatePlan(drop('aws_ecs_task_definition.sanitize'), REAL)).toMatchObject({
      reason: 'family_missing',
    })
    expect(evaluatePlan(drop('aws_cloudwatch_metric_alarm.reap_heartbeat'), REAL)).toMatchObject({
      reason: 'family_missing',
      address: 'aws_cloudwatch_metric_alarm.reap_heartbeat',
    })

    const updated = load('first-pin.json')
    ;(find(updated, 'aws_ecs_task_definition.sanitize').change as { actions: string[] }).actions = [
      'update',
    ]
    expect(evaluatePlan(updated, REAL)).toMatchObject({ reason: 'unexpected_action' })

    const createdSchedule = load('first-pin.json')
    ;(
      find(createdSchedule, 'aws_scheduler_schedule.reaper').change as { actions: string[] }
    ).actions = ['create']
    expect(evaluatePlan(createdSchedule, REAL)).toMatchObject({ reason: 'unexpected_action' })

    const paused = load('first-pin.json')
    for (const address of [
      'aws_ecs_task_definition.sanitize',
      'aws_ecs_task_definition.sanitize_reaper',
    ]) {
      const change = find(paused, address)
      ;(change.change as { actions: string[]; before: unknown }).actions = ['no-op']
      ;(change.change as { before: unknown }).before = structuredClone(body(change, 'after'))
    }
    body(find(paused, 'aws_scheduler_schedule.reaper'), 'after').state = 'PAUSED'
    expect(evaluatePlan(paused, REAL)).toMatchObject({ reason: 'attribute_changed', path: 'state' })

    const badImage = load('first-pin.json')
    body(find(badImage, 'aws_ecs_task_definition.sanitize'), 'after').container_definitions = '{'
    expect(evaluatePlan(badImage, REAL)).toMatchObject({ reason: 'digest_mismatch' })

    const notArray = load('first-pin.json')
    body(find(notArray, 'aws_ecs_task_definition.sanitize'), 'after').container_definitions = '{}'
    expect(evaluatePlan(notArray, REAL)).toMatchObject({ reason: 'digest_mismatch' })

    const noImage = load('first-pin.json')
    const containers = JSON.parse(
      String(
        body(find(noImage, 'aws_ecs_task_definition.sanitize'), 'after').container_definitions,
      ),
    ) as Record<string, unknown>[]
    delete containers[0].image
    body(find(noImage, 'aws_ecs_task_definition.sanitize'), 'after').container_definitions =
      JSON.stringify(containers)
    expect(evaluatePlan(noImage, REAL)).toMatchObject({ reason: 'digest_mismatch' })

    const short = load('first-pin.json')
    body(find(short, 'aws_ecs_task_definition.sanitize'), 'after').container_definitions = '[]'
    expect(evaluatePlan(short, REAL)).toMatchObject({ reason: 'digest_mismatch' })

    const sentinelLive = load('first-pin.json')
    for (const address of [
      'aws_ecs_task_definition.sanitize',
      'aws_ecs_task_definition.sanitize_reaper',
    ]) {
      const change = find(sentinelLive, address)
      ;(change.change as { actions: string[]; before: unknown }).actions = ['no-op']
      ;(change.change as { before: unknown }).before = structuredClone(body(change, 'before'))
    }
    expect(evaluatePlan(sentinelLive, REAL)).toMatchObject({ reason: 'third_digest' })

    const earlySchedule = load('first-pin.json')
    body(find(earlySchedule, 'aws_scheduler_schedule.reaper'), 'before').state = 'ENABLED'
    expect(evaluatePlan(earlySchedule, REAL)).toMatchObject({ reason: 'first_pin_schedule' })

    const earlyAlarm = load('first-pin.json')
    body(find(earlyAlarm, 'aws_cloudwatch_metric_alarm.reap_heartbeat'), 'before').actions_enabled =
      true
    expect(evaluatePlan(earlyAlarm, REAL)).toMatchObject({ reason: 'first_pin_alarm' })

    const deferredFlag = load('first-pin.json')
    resources(deferredFlag).push({
      address: 'data.aws_vpc.extra',
      mode: 'data',
      deferred: true,
      change: { actions: ['read'], before: null, after: {} },
    })
    expect(evaluatePlan(deferredFlag, REAL)).toMatchObject({ reason: 'deferred_read' })

    const blank = load('first-pin.json')
    resources(blank).push({
      mode: 'managed',
      change: { actions: ['update'], before: {}, after: { a: 1 } },
    })
    expect(evaluatePlan(blank, REAL)).toMatchObject({ reason: 'unexpected_address' })

    const rootDiff = load('first-pin.json')
    const schedule = find(rootDiff, 'aws_scheduler_schedule.reaper').change as { before: unknown }
    schedule.before = null
    expect(evaluatePlan(rootDiff, REAL).ok).toBe(false)

    const tagged = load('first-pin.json')
    for (const address of [
      'aws_ecs_task_definition.sanitize',
      'aws_ecs_task_definition.sanitize_reaper',
    ]) {
      const change = find(tagged, address)
      ;(change.change as { actions: string[] }).actions = ['no-op']
      setImage(change, 'before', `${REPO}:latest`)
      setImage(change, 'after', `${REPO}:latest`)
    }
    expect(evaluatePlan(tagged, REAL)).toMatchObject({ reason: 'prior image unreadable' })
  })

  it('accepts a no-op plan and a family with no prior image', () => {
    const plan = load('first-pin.json')
    for (const address of [
      'aws_ecs_task_definition.sanitize',
      'aws_ecs_task_definition.sanitize_reaper',
      'aws_scheduler_schedule.reaper',
      'aws_cloudwatch_metric_alarm.reap_heartbeat',
    ]) {
      const change = find(plan, address)
      const after = body(change, 'after')
      ;(change.change as { actions: string[]; before: unknown }).actions = ['no-op']
      ;(change.change as { before: unknown }).before = structuredClone(after)
    }
    expect(evaluatePlan(plan, REAL)).toEqual({ ok: true, apply: false })

    const created = load('first-pin.json')
    const run = find(created, 'aws_ecs_task_definition.sanitize')
    ;(run.change as { actions: string[]; before: unknown }).actions = ['create']
    ;(run.change as { before: unknown }).before = null
    const reaper = find(created, 'aws_ecs_task_definition.sanitize_reaper')
    ;(reaper.change as { actions: string[]; before: unknown }).actions = ['create']
    ;(reaper.change as { before: unknown }).before = null
    const result: GuardResult = evaluatePlan(created, REAL)
    expect(result).toEqual({ ok: true, apply: true })
  })
})

describe('formatGuardFailure', () => {
  it('names the four states from injected results', () => {
    const text = formatGuardFailure({
      runRevision: '2',
      runDigest: REAL,
      reaperRevision: null,
      reaperDigest: SENTINEL_DIGEST,
      scheduleTarget: 'task/quiver-sanitize-reaper:2',
      scheduleState: 'DISABLED',
      heartbeatActionsEnabled: false,
      pinnedCommit: null,
      releaseCommit: 'a'.repeat(40),
    })
    expect(text).toContain('run_revision 2')
    expect(text).toContain('reaper_revision absent')
    expect(text).toContain('schedule_state DISABLED')
    expect(text).toContain('heartbeat_actions_enabled false')
    expect(text).toContain(`release_commit ${'a'.repeat(40)}`)
    expect(text).not.toContain('parameter')
  })

  it('reads the live plan values and the pinned tag', () => {
    const pinned = 'a'.repeat(40)
    const text = formatGuardFailure(
      guardSurfaces(load('real-to-real.json'), 'b'.repeat(40), pinned),
    )
    expect(text).toContain('run_revision 2')
    expect(text).toContain(`run_digest ${THIRD}`)
    expect(text).toContain('schedule_state ENABLED')
    expect(text).toContain('schedule_target task/quiver-sanitize-reaper:2')
    expect(text).toContain('heartbeat_actions_enabled true')
    expect(text).toContain(`pinned_commit ${pinned}`)
    expect(text).toContain(`release_commit ${'b'.repeat(40)}`)
    expect(text).not.toContain('sha256:bbbb')
    expect(liveRunDigest(load('real-to-real.json'))).toBe(THIRD)
    expect(liveRunDigest(load('first-pin.json'))).toBeNull()
    expect(liveRunDigest({})).toBeNull()
    const tagged = load('first-pin.json')
    setImage(find(tagged, 'aws_ecs_task_definition.sanitize'), 'before', `${REPO}:latest`)
    expect(liveRunDigest(tagged)).toBeNull()
    const empty = formatGuardFailure(guardSurfaces({}, 'b'.repeat(40), null))
    expect(empty).toContain('run_revision absent')
    expect(empty).toContain('pinned_commit absent')
    const broken = load('real-to-real.json')
    body(find(broken, 'aws_ecs_task_definition.sanitize'), 'before').container_definitions = '{'
    delete body(find(broken, 'aws_ecs_task_definition.sanitize'), 'before').revision
    expect(guardSurfaces(broken, 'b'.repeat(40), null)).toMatchObject({
      pinnedCommit: null,
      runDigest: null,
      runRevision: null,
    })
  })
})
