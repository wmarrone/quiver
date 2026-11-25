import {
  DescribeTaskDefinitionCommand,
  type ECSClient,
  type TaskDefinition,
} from '@aws-sdk/client-ecs'
import {
  GetLogEventsCommand,
  ResourceNotFoundException,
  type CloudWatchLogsClient,
  type OutputLogEvent,
} from '@aws-sdk/client-cloudwatch-logs'
import { RUN_ID } from '../audit/auditRecord.js'
import { listRunTasks, matchClone, type CloneMatch } from '../isolate/taskMatch.js'
import { SCHEMA_NAME } from '../ident.js'
import { PHASES } from '../measure/progress.js'
import { RUN_FAMILY } from '../pin/targets.js'

// QVR-256 slice 6 (BH256R-4). Operator role only, read only. It answers one question: is this run
// moving? The answer comes from three places: ECS (the task state), the run's audit stream (start
// and final lines) and the task's own log stream (the latest progress line). Only phase names,
// schema names and numbers are read out of a log line. Nothing else is printed.

export interface StatusDeps {
  ecs: ECSClient
  logs: CloudWatchLogsClient
  cluster: string
  auditGroup: string
  now?: () => number
}

export interface Progress {
  phase: string
  event: string | null
  table: string | null
  rows_done: number | null
  rows_total: number | null
  rows_per_s: number | null
  worker: number | null
  /** Seconds since the last progress line was written. */
  age_s: number
}

export interface RunStatus {
  run_id: string
  task: CloneMatch['matched'] | 'unknown'
  started: boolean
  outcome: string | null
  progress: Progress | null
}

function taskIdOf(taskArn: string): string {
  return taskArn.slice(taskArn.lastIndexOf('/') + 1)
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** The latest line of a task log whose body is a phase line this package wrote. */
export function progressOf(events: readonly OutputLogEvent[], nowMs: number): Progress | null {
  for (const event of [...events].reverse()) {
    const message = event.message ?? ''
    const brace = message.indexOf(' {')
    if (brace < 0) continue
    let body: unknown
    try {
      body = JSON.parse(message.slice(brace + 1))
    } catch {
      continue
    }
    if (body === null || typeof body !== 'object') continue
    const fields = body as Record<string, unknown>
    const phase = fields.phase
    if (typeof phase !== 'string' || !(PHASES as readonly string[]).includes(phase)) continue
    const table = typeof fields.table === 'string' && SCHEMA_NAME.test(fields.table)
    return {
      phase,
      event:
        typeof fields.event === 'string' && /^phase\.[a-z]+$/.test(fields.event)
          ? fields.event
          : null,
      table: table ? String(fields.table) : null,
      rows_done: numberOf(fields.rows_done),
      rows_total: numberOf(fields.rows_total),
      rows_per_s: numberOf(fields.rows_per_s),
      worker: numberOf(fields.worker),
      age_s: Math.max(0, Math.round((nowMs - (event.timestamp ?? nowMs)) / 1000)),
    }
  }
  return null
}

async function readEvents(
  logs: CloudWatchLogsClient,
  group: string,
  stream: string,
  fromHead: boolean,
): Promise<OutputLogEvent[]> {
  try {
    const out = await logs.send(
      new GetLogEventsCommand({
        logGroupName: group,
        logStreamName: stream,
        startFromHead: fromHead,
        limit: fromHead ? 100 : 50,
      }),
    )
    return out.events ?? []
  } catch (error) {
    // A run that has not written yet has no stream.
    if (error instanceof ResourceNotFoundException) return []
    throw error
  }
}

function auditEvents(events: readonly OutputLogEvent[]): Map<string, Record<string, unknown>> {
  const found = new Map<string, Record<string, unknown>>()
  for (const event of events) {
    try {
      const line = JSON.parse(event.message ?? '') as Record<string, unknown>
      if (typeof line.event === 'string' && !found.has(line.event)) found.set(line.event, line)
    } catch {
      // A line that is not JSON is not an audit record.
    }
  }
  return found
}

/** Where the task writes its log, from its own task definition. No environment variable names it. */
export function logLocation(
  definition: TaskDefinition | undefined,
  taskArn: string,
): { group: string; stream: string } | null {
  const container = definition?.containerDefinitions?.find(
    (item) => item.logConfiguration?.logDriver === 'awslogs',
  )
  const options = container?.logConfiguration?.options
  const group = options?.['awslogs-group']
  const prefix = options?.['awslogs-stream-prefix']
  if (container?.name === undefined || group === undefined || prefix === undefined) return null
  return { group, stream: `${prefix}/${container.name}/${taskIdOf(taskArn)}` }
}

async function progressFor(
  deps: StatusDeps,
  match: CloneMatch,
  definition: string,
): Promise<Progress | null> {
  if (match.taskArn === null || definition.length === 0) return null
  const described = await deps.ecs.send(
    new DescribeTaskDefinitionCommand({ taskDefinition: definition }),
  )
  const where = logLocation(described.taskDefinition, match.taskArn)
  if (where === null) return null
  const events = await readEvents(deps.logs, where.group, where.stream, false)
  return progressOf(events, (deps.now ?? Date.now)())
}

export async function runStatus(deps: StatusDeps, runId: string): Promise<RunStatus> {
  if (!RUN_ID.test(runId)) throw new Error('status run id is not the generated format')
  const tasks = await listRunTasks(deps.ecs, deps.cluster, RUN_FAMILY)
  if (tasks === 'failed') throw new Error('status cannot list the task')
  const match = matchClone(tasks, runId)
  const audit = auditEvents(await readEvents(deps.logs, deps.auditGroup, `run/${runId}`, true))
  const live = match.matched === 'running' || match.matched === 'stopping'
  const definition = tasks.find((task) => task.runId === runId)?.definition ?? ''
  return {
    run_id: runId,
    task: match.matched,
    started: audit.has('run.start'),
    outcome:
      typeof audit.get('run.final')?.outcome === 'string'
        ? String(audit.get('run.final')?.outcome)
        : null,
    progress: live ? await progressFor(deps, match, definition) : null,
  }
}
