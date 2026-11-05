/**
 * Read pin surfaces out of `terraform show -json`. No AWS client.
 */

import { digestFromImage } from '../src/pin/pinCheck.js'
import { SENTINEL_DIGEST } from '../src/pin/targets.js'

const DIGEST = /^sha256:[0-9a-f]{64}$/

export const RUN = 'aws_ecs_task_definition.sanitize'
export const REAPER = 'aws_ecs_task_definition.sanitize_reaper'
export const SCHEDULE = 'aws_scheduler_schedule.reaper'
export const ALARM = 'aws_cloudwatch_metric_alarm.reap_heartbeat'

export interface PinSurfaces {
  runRevision: string | null
  runDigest: string | null
  reaperRevision: string | null
  reaperDigest: string | null
  scheduleTarget: string | null
  scheduleState: string | null
  heartbeatActionsEnabled: boolean | null
  pinnedCommit: string | null
  releaseCommit: string
}

export function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

export function imageValue(body: Record<string, unknown> | null): string | null {
  if (!body) return null
  const raw = body.container_definitions
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return null
    const first = record(parsed[0])
    const image = first?.image
    return typeof image === 'string' ? image : null
  } catch {
    return null
  }
}

export function digestOf(image: string | null): string | null | 'unreadable' {
  if (image === null) return null
  return digestFromImage(image) ?? 'unreadable'
}

export function real(digest: string | null | 'unreadable'): digest is string {
  return typeof digest === 'string' && digest !== SENTINEL_DIGEST && DIGEST.test(digest)
}

export function formatGuardFailure(state: PinSurfaces): string {
  const cell = (value: string | boolean | null): string =>
    value === null ? 'absent' : String(value)
  return [
    `run_revision ${cell(state.runRevision)}`,
    `run_digest ${cell(state.runDigest)}`,
    `reaper_revision ${cell(state.reaperRevision)}`,
    `reaper_digest ${cell(state.reaperDigest)}`,
    `schedule_target ${cell(state.scheduleTarget)}`,
    `schedule_state ${cell(state.scheduleState)}`,
    `heartbeat_actions_enabled ${cell(state.heartbeatActionsEnabled)}`,
    `pinned_commit ${cell(state.pinnedCommit)}`,
    `release_commit ${state.releaseCommit}`,
  ].join('\n')
}

function scheduleTaskArn(body: Record<string, unknown> | null): string | null {
  if (!body) return null
  const target = body.target
  const block = Array.isArray(target) ? record(target[0]) : record(target)
  if (!block) return null
  const ecs = block.ecs_parameters
  const params = Array.isArray(ecs) ? record(ecs[0]) : record(ecs)
  const arn = params?.task_definition_arn
  return typeof arn === 'string' ? arn : null
}

function revisionOf(body: Record<string, unknown> | null): string | null {
  if (!body) return null
  if (typeof body.revision === 'number' || typeof body.revision === 'string')
    return String(body.revision)
  return null
}

/** Live family digest that is real and is not the verified digest, when there is exactly one. */
export function laggingDigest(plan: unknown, expectedDigest: string): string | null {
  const root = record(plan)
  const changes = Array.isArray(root?.resource_changes) ? root.resource_changes : []
  const found = new Set<string>()
  for (const address of [RUN, REAPER]) {
    for (const item of changes) {
      const resource = record(item)
      if (resource?.address !== address) continue
      const change = record(resource.change)
      const actions = Array.isArray(change?.actions) ? change.actions : []
      const before = record(change?.before)
      const after = record(change?.after)
      const body = actions.length === 1 && actions[0] === 'no-op' ? (before ?? after) : before
      const value = digestOf(imageValue(body))
      if (real(value) && value !== expectedDigest) found.add(value)
    }
  }
  return found.size === 1 ? [...found][0] : null
}

/** Digest of the live run task, when it is a real image the pin can look up. */
export function liveRunDigest(plan: unknown): string | null {
  const root = record(plan)
  const changes = Array.isArray(root?.resource_changes) ? root.resource_changes : []
  for (const item of changes) {
    const resource = record(item)
    if (resource?.address !== RUN) continue
    const before = record(record(resource.change)?.before)
    const value = digestOf(imageValue(before))
    if (value === null || value === 'unreadable' || value === SENTINEL_DIGEST) return null
    return value
  }
  return null
}

/** Live values from `before`. The pinned commit comes from the live image's `pinned-` tag, not the plan. */
export function guardSurfaces(
  plan: unknown,
  releaseCommit: string,
  pinnedCommit: string | null,
): PinSurfaces {
  const root = record(plan)
  const changes = Array.isArray(root?.resource_changes) ? root.resource_changes : []
  const bodyOf = (address: string): Record<string, unknown> | null => {
    for (const item of changes) {
      const resource = record(item)
      if (resource?.address !== address) continue
      return record(record(resource.change)?.before)
    }
    return null
  }
  const run = bodyOf(RUN)
  const reaper = bodyOf(REAPER)
  const schedule = bodyOf(SCHEDULE)
  const alarm = bodyOf(ALARM)
  const digest = (body: Record<string, unknown> | null): string | null => {
    const value = digestOf(imageValue(body))
    return value === 'unreadable' ? null : value
  }
  const enabled = alarm?.actions_enabled
  return {
    runRevision: revisionOf(run),
    runDigest: digest(run),
    reaperRevision: revisionOf(reaper),
    reaperDigest: digest(reaper),
    scheduleTarget: scheduleTaskArn(schedule),
    scheduleState: typeof schedule?.state === 'string' ? schedule.state : null,
    heartbeatActionsEnabled: typeof enabled === 'boolean' ? enabled : null,
    pinnedCommit,
    releaseCommit,
  }
}
