/**
 * Allowlist over `terraform show -json`. Fixtures pass JSON. No AWS client.
 */

import { digestFromImage } from '../src/pin/pinCheck.js'
import { SENTINEL_DIGEST } from '../src/pin/targets.js'
import { PINNED_TAG } from './sanitizeReleaseGate.js'

const DIGEST = /^sha256:[0-9a-f]{64}$/
const RUN = 'aws_ecs_task_definition.sanitize'
const REAPER = 'aws_ecs_task_definition.sanitize_reaper'
const SCHEDULE = 'aws_scheduler_schedule.reaper'
const ALARM = 'aws_cloudwatch_metric_alarm.reap_heartbeat'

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

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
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

function imageValue(body: Record<string, unknown> | null): string | null {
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

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(',')}]`
  const object = record(value)
  if (!object) return JSON.stringify(value ?? null) as string
  return `{${Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(object[key])}`)
    .join(',')}}`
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
    return stable(restLeft) === stable(restRight)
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

function digestOf(image: string | null): string | null | 'unreadable' {
  if (image === null) return null
  return digestFromImage(image) ?? 'unreadable'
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
    const drifted = diffPaths(beforeBody, afterBody, '')
    if (drifted.length > 0) return fail('attribute_changed', address, drifted[0] as string)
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

function real(digest: string | null | 'unreadable'): digest is string {
  return typeof digest === 'string' && digest !== SENTINEL_DIGEST && DIGEST.test(digest)
}

function live(family: Family): string | null | 'unreadable' {
  return family.changed ? family.beforeDigest : family.afterDigest
}

function planned(family: Family, expected: string): string | null | 'unreadable' {
  return family.changed ? family.afterDigest : live(family) === expected ? expected : live(family)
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
  if (!DIGEST.test(expectedDigest) || expectedDigest === SENTINEL_DIGEST) {
    return fail('digest_mismatch', '', 'expected')
  }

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
