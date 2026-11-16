/**
 * Allowlist over `terraform show -json`. Fixtures pass JSON. No AWS client.
 */

import { digestFromImage } from '../src/pin/pinCheck.js'
import { SENTINEL_DIGEST } from '../src/pin/targets.js'
import {
  ALARM,
  REAPER,
  RUN,
  SCHEDULE,
  digestOf,
  imageValue,
  real,
  record,
} from './sanitizePlanRead.js'
import { PINNED_TAG } from './sanitizeReleaseGate.js'

export type { PinSurfaces } from './sanitizePlanRead.js'
export {
  formatGuardFailure,
  guardSurfaces,
  laggingDigest,
  liveRunDigest,
} from './sanitizePlanRead.js'

/** Task-definition attributes a scrubbed pin plan may change besides the image. */
export const COMPUTED_TASK_ATTRIBUTES = ['arn', 'id', 'revision', 'arn_without_revision'] as const

const ALARM_PATHS = new Set(['actions_enabled'])
const SCHEDULE_TARGET = /^target(?:\.\d+)?\.ecs_parameters(?:\.\d+)?\.task_definition_arn$/

export interface GuardFailure {
  ok: false
  reason: string
  address: string
  path: string
}

export type GuardResult = { ok: true; apply: boolean } | GuardFailure

/**
 * The previous pin. The pin job describes this digest in the prod registry
 * and passes the tag list through. The guard does not infer the digest from
 * a split, and it does not trust a boolean in place of the tags.
 */
export interface PriorPin {
  digest: string | null
  tags: readonly string[]
}

/** Remote data reads in a sanitize plan. Any other data read is rejected. */
export const PIN_PLAN_DATA_READS = new Set([
  'data.aws_caller_identity.current',
  'data.aws_ecs_container_definition.live_reaper',
  'data.aws_ecs_container_definition.live_sanitize',
  'data.aws_iam_openid_connect_provider.github',
  'data.aws_iam_policy_document.ci_boundary_deny',
  'data.aws_iam_policy_document.deny_audit_log_mutation',
  'data.aws_iam_policy_document.deny_audit_log_read',
  'data.aws_iam_policy_document.deny_deployed_release',
  'data.aws_iam_policy_document.distribution',
  'data.aws_iam_policy_document.ecs_tasks_assume',
  'data.aws_iam_policy_document.execution',
  'data.aws_iam_policy_document.job',
  'data.aws_iam_policy_document.operator',
  'data.aws_iam_policy_document.operator_assume',
  'data.aws_iam_policy_document.pepper_secret',
  'data.aws_iam_policy_document.read_deployed_release',
  'data.aws_iam_policy_document.reaper',
  'data.aws_iam_policy_document.reaper_assume',
  'data.aws_iam_policy_document.reaper_task',
  'data.aws_iam_policy_document.sanitize_build',
  'data.aws_iam_policy_document.sanitize_release',
  'data.aws_iam_policy_document.sanitize_repo',
  'data.aws_iam_policy_document.sanitize_test_repo',
  'data.aws_iam_session_context.current',
  'data.aws_sns_topic.oncall',
  'data.aws_subnets.private',
  'data.aws_vpc.prod',
])

interface Change {
  address: string
  mode: string
  actions: string[]
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  afterUnknown: unknown
  deferred: boolean
  importing: boolean
  previousAddress: string | null
}

function fail(reason: string, address = '', path = ''): GuardFailure {
  return { ok: false, reason, address, path }
}

function containsTrue(value: unknown): boolean {
  if (value === true) return true
  if (typeof value !== 'object' || value === null) return false
  return Object.values(value).some((item) => containsTrue(item))
}

function parseChange(value: unknown): Change | GuardFailure {
  const resource = record(value)
  const change = record(resource?.change)
  if (!resource || !change || !Array.isArray(change.actions)) return fail('unparseable')
  const actions = change.actions.filter((item): item is string => typeof item === 'string')
  return {
    address: typeof resource.address === 'string' ? resource.address : '',
    mode: typeof resource.mode === 'string' ? resource.mode : 'managed',
    actions,
    before: record(change.before),
    after: record(change.after),
    afterUnknown: change.after_unknown ?? null,
    deferred: resource.deferred === true || containsTrue(change.after_unknown),
    importing: change.importing !== undefined && change.importing !== null,
    previousAddress:
      typeof resource.previous_address === 'string' ? resource.previous_address : null,
  }
}

function diffPaths(before: unknown, after: unknown, prefix: string): string[] {
  if (Object.is(before, after)) return []
  if (Array.isArray(before) || Array.isArray(after)) {
    const left = Array.isArray(before) ? before : []
    const right = Array.isArray(after) ? after : []
    const paths: string[] = []
    const count = Math.max(left.length, right.length)
    for (let index = 0; index < count; index += 1) {
      const next = prefix ? `${prefix}.${index}` : String(index)
      paths.push(...diffPaths(left[index], right[index], next))
    }
    return paths
  }
  const left = record(before)
  const right = record(after)
  if (!left || !right) return [prefix || '(root)']
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  const paths: string[] = []
  for (const key of keys) {
    paths.push(...diffPaths(left[key], right[key], prefix ? `${prefix}.${key}` : key))
  }
  return paths
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(',')}]`
  const object = record(value)
  if (!object) return JSON.stringify(value ?? null) as string
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(object[key])}`)
    .join(',')}}`
}

/** Null, "", and [] are unset. The API stores those container fields when config omits them. */
function stripUnset(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripUnset(item))
  const object = record(value)
  if (!object) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(object)) {
    const child = stripUnset(object[key])
    const empty = Array.isArray(child) && child.length === 0
    if (child === undefined || child === null || child === '' || empty) continue
    out[key] = child
  }
  return out
}

function containersEqual(before: string, after: string): boolean {
  const left = JSON.parse(before) as unknown[]
  const right = JSON.parse(after) as unknown[]
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
  return left.every((item, index) => {
    const a = record(item)
    const b = record(right[index])
    if (!a || !b) return false
    const restLeft = { ...a }
    const restRight = { ...b }
    delete restLeft.image
    delete restRight.image
    return stable(stripUnset(restLeft)) === stable(stripUnset(restRight))
  })
}

function stripUnknown(value: unknown, unknown: unknown): unknown {
  if (unknown === true) return undefined
  if (Array.isArray(value) && Array.isArray(unknown)) {
    return value.map((item, index) => stripUnknown(item, unknown[index]))
  }
  const body = record(value)
  const flags = record(unknown)
  if (!body || !flags) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(body)) {
    const child = stripUnknown(body[key], flags[key])
    if (child !== undefined) out[key] = child
  }
  return out
}

function repoOf(image: string): string {
  const at = image.lastIndexOf('@')
  return at === -1 ? image : image.slice(0, at)
}

function pair(actions: string[]): boolean {
  const sorted = [...actions].sort()
  return sorted.length === 2 && sorted[0] === 'create' && sorted[1] === 'delete'
}

interface Family {
  address: string
  changed: boolean
  beforeDigest: string | null | 'unreadable'
  afterDigest: string | null | 'unreadable'
}

/** Null, a missing key, and "" are the same unset top-level task attribute. */
function unsetAttribute(value: unknown): boolean {
  return value === undefined || value === null || value === ''
}

function taskAttributeDrift(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): string[] {
  const drifted: string[] = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (unsetAttribute(before[key]) && unsetAttribute(after[key])) continue
    drifted.push(...diffPaths(before[key], after[key], key))
  }
  return drifted.sort()
}

function familyOf(change: Change | undefined, address: string): Family | GuardFailure {
  if (!change) return fail('family_missing', address)
  if (change.actions.length === 1 && change.actions[0] === 'no-op') {
    const image = imageValue(change.before) ?? imageValue(change.after)
    const digest = digestOf(image)
    return { address, changed: false, beforeDigest: digest, afterDigest: digest }
  }
  const createOnly = change.actions.length === 1 && change.actions[0] === 'create'
  if (!pair(change.actions) && !(createOnly && change.before === null)) {
    return fail('unexpected_action', address, change.actions.join(','))
  }
  if (!change.after) return fail('unparseable', address)
  const beforeImage = imageValue(change.before)
  const afterImage = imageValue(change.after)
  if (beforeImage !== null && digestFromImage(beforeImage) === null) {
    return fail('prior image unreadable', address, 'container_definitions[0].image')
  }
  if (afterImage === null) return fail('digest_mismatch', address, 'container_definitions[0].image')
  if (beforeImage !== null && repoOf(beforeImage) !== repoOf(afterImage)) {
    return fail('repository_changed', address, 'container_definitions[0].image')
  }
  if (change.before) {
    const beforeBody = record(stripUnknown(change.before, change.afterUnknown)) ?? {}
    const afterBody = record(stripUnknown(change.after, change.afterUnknown)) ?? {}
    delete beforeBody.container_definitions
    delete afterBody.container_definitions
    for (const key of COMPUTED_TASK_ATTRIBUTES) {
      delete beforeBody[key]
      delete afterBody[key]
    }
    const drifted = taskAttributeDrift(beforeBody, afterBody)
    if (drifted.length > 0) return fail('attribute_changed', address, drifted.join(','))
    const beforeRaw = change.before.container_definitions
    const afterRaw = change.after.container_definitions
    if (
      typeof beforeRaw === 'string' &&
      typeof afterRaw === 'string' &&
      !containersEqual(beforeRaw, afterRaw)
    ) {
      return fail('container_changed', address, 'container_definitions')
    }
  }
  return {
    address,
    changed: true,
    beforeDigest: digestOf(beforeImage),
    afterDigest: digestOf(afterImage),
  }
}

function scheduleAllowed(path: string): boolean {
  return path === 'state' || SCHEDULE_TARGET.test(path)
}

function attributeMove(change: Change, allowed: (path: string) => boolean): GuardFailure | null {
  if (change.actions.length === 1 && change.actions[0] === 'no-op') return null
  if (!(change.actions.length === 1 && change.actions[0] === 'update')) {
    return fail('unexpected_action', change.address, change.actions.join(','))
  }
  const paths = diffPaths(
    stripUnknown(change.before, change.afterUnknown),
    stripUnknown(change.after, change.afterUnknown),
    '',
  )
  for (const path of paths) {
    if (!allowed(path)) return fail('attribute_changed', change.address, path)
  }
  return null
}

function live(family: Family): string | null | 'unreadable' {
  return family.changed ? family.beforeDigest : family.afterDigest
}

function planned(family: Family, expected: string): string | null | 'unreadable' {
  return family.changed ? family.afterDigest : live(family) === expected ? expected : live(family)
}

/**
 * A real/real split finishes only toward the verified digest. The other live
 * digest must be the prior pin, and that pin must carry a `pinned-` tag.
 * Schedule state and the heartbeat alarm stay on.
 */
function finishRealSplit(
  other: string,
  schedule: Change,
  alarm: Change,
  prior: PriorPin | null,
  managed: number,
): GuardResult {
  if (!prior || !real(prior.digest)) return fail('prior_unpinned', '', 'pinned')
  if (prior.digest !== other) return fail('split_real')
  if (prior.tags.length === 0) return fail('prior_lookup', '', 'pinned')
  const pinned = prior.tags.filter((tag) => PINNED_TAG.test(tag))
  if (pinned.length === 0) return fail('prior_unpinned', '', 'pinned')
  if (pinned.length !== 1) return fail('prior_tags', '', 'pinned')
  const beforeState = schedule.before?.state
  const afterState = schedule.after?.state
  if (beforeState !== 'ENABLED' || afterState !== 'ENABLED') {
    if (beforeState === 'ENABLED' && afterState === 'DISABLED') {
      return fail('schedule_off', SCHEDULE, 'state')
    }
    return fail('state_flip', SCHEDULE, 'state')
  }
  const beforeAlarm = alarm.before?.actions_enabled
  const afterAlarm = alarm.after?.actions_enabled
  if (beforeAlarm !== true || afterAlarm !== true) {
    if (beforeAlarm === true && afterAlarm === false) {
      return fail('alarm_off', ALARM, 'actions_enabled')
    }
    return fail('alarm_flip', ALARM, 'actions_enabled')
  }
  return { ok: true, apply: managed > 0 }
}

/** Accept only the four pin addresses. A no-op plan skips apply. */
export function evaluatePlan(
  plan: unknown,
  expectedDigest: string,
  prior: PriorPin | null = null,
): GuardResult {
  const root = record(plan)
  if (!root || !Array.isArray(root.resource_changes)) return fail('unparseable')
  const version = typeof root.format_version === 'string' ? root.format_version : ''
  const major = Number(version.split('.')[0])
  if (!Number.isInteger(major) || major !== 1) return fail('unknown_format')
  if (root.errored === true) return fail('errored')
  if (root.resource_changes.length === 0) return fail('empty_plan')
  if (!real(expectedDigest)) return fail('digest_mismatch', '', 'expected')

  const changes: Change[] = []
  for (const item of root.resource_changes) {
    const parsed = parseChange(item)
    if ('ok' in parsed) return parsed
    changes.push(parsed)
  }

  let managed = 0
  for (const change of changes) {
    if (change.previousAddress) return fail('moved', change.address, change.previousAddress)
    if (change.actions.length === 1 && change.actions[0] === 'no-op') continue
    if (change.mode === 'data' && change.actions.length === 1 && change.actions[0] === 'read') {
      if (change.deferred) return fail('deferred_read', change.address)
      if (!PIN_PLAN_DATA_READS.has(change.address)) return fail('data_read', change.address)
      continue
    }
    if (change.actions.includes('forget')) return fail('forget', change.address)
    if (change.importing) return fail('import', change.address)
    if (![RUN, REAPER, SCHEDULE, ALARM].includes(change.address)) {
      return fail('unexpected_address', change.address)
    }
    managed += 1
  }

  const byAddress = new Map(changes.map((change) => [change.address, change]))
  const run = familyOf(byAddress.get(RUN), RUN)
  if ('ok' in run) return run
  const reaper = familyOf(byAddress.get(REAPER), REAPER)
  if ('ok' in reaper) return reaper
  for (const family of [run, reaper]) {
    if (family.beforeDigest === 'unreadable' || family.afterDigest === 'unreadable') {
      return fail('prior image unreadable', family.address, 'container_definitions[0].image')
    }
    if (family.changed && family.afterDigest !== expectedDigest) {
      return fail('third_digest', family.address, 'container_definitions[0].image')
    }
  }

  const schedule = byAddress.get(SCHEDULE)
  const alarm = byAddress.get(ALARM)
  if (!schedule) return fail('family_missing', SCHEDULE)
  if (!alarm) return fail('family_missing', ALARM)
  const scheduleDiff = attributeMove(schedule, scheduleAllowed)
  if (scheduleDiff) return scheduleDiff
  const alarmDiff = attributeMove(alarm, (path) => ALARM_PATHS.has(path))
  if (alarmDiff) return alarmDiff

  const lives = [live(run), live(reaper)]
  const liveReal = lives.filter((digest): digest is string => real(digest))
  const realSplit = liveReal.length === 2 && liveReal[0] !== liveReal[1]
  if (realSplit && lives.filter((digest) => digest === expectedDigest).length !== 1) {
    return fail('split_real')
  }
  const plannedDigests = [planned(run, expectedDigest), planned(reaper, expectedDigest)]
  if (plannedDigests.some((digest) => digest !== expectedDigest)) {
    return fail('third_digest', '', 'planned')
  }
  if (realSplit) {
    const other = liveReal.find((digest) => digest !== expectedDigest) as string
    return finishRealSplit(other, schedule, alarm, prior, managed)
  }
  const sentinelOrMissing = (digest: string | null | 'unreadable'): boolean =>
    digest === null || digest === SENTINEL_DIGEST
  const first = lives.every(sentinelOrMissing) && (run.changed || reaper.changed)
  if (first) {
    if (schedule.before?.state !== 'DISABLED' || schedule.after?.state !== 'ENABLED') {
      return fail('first_pin_schedule', SCHEDULE, 'state')
    }
    if (alarm.before?.actions_enabled !== false || alarm.after?.actions_enabled !== true) {
      return fail('first_pin_alarm', ALARM, 'actions_enabled')
    }
    return { ok: true, apply: true }
  }

  const samePrior =
    liveReal.length === 2 && liveReal[0] === liveReal[1] && liveReal[0] !== expectedDigest
  if (samePrior) {
    if (!run.changed || !reaper.changed) return fail('third_digest')
    if (schedule.before?.state !== 'ENABLED' || schedule.after?.state !== 'ENABLED') {
      return fail('schedule_off', SCHEDULE, 'state')
    }
    if (alarm.before?.actions_enabled === false || alarm.after?.actions_enabled === false) {
      return fail('alarm_off', ALARM, 'actions_enabled')
    }
    return { ok: true, apply: true }
  }

  if (!lives.some((digest) => digest === expectedDigest)) return fail('third_digest')
  const beforeState = schedule.before?.state
  const afterState = schedule.after?.state
  if (beforeState === 'ENABLED' && afterState === 'DISABLED') {
    return fail('schedule_off', SCHEDULE, 'state')
  }
  if (alarm.before?.actions_enabled === true && alarm.after?.actions_enabled === false) {
    return fail('alarm_off', ALARM, 'actions_enabled')
  }
  if (beforeState !== undefined && afterState !== undefined && beforeState !== afterState) {
    if (!(beforeState === 'DISABLED' && afterState === 'ENABLED')) {
      return fail('attribute_changed', SCHEDULE, 'state')
    }
  }
  return { ok: true, apply: managed > 0 }
}
