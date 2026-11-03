import { RUN_ID_PATTERN } from '../isolate/preflight.js'
import { assertNoDocumentOverride } from './imageSchema.js'
import { PinLookupError } from './pinClients.js'
import { assertConstant, type PinDecision, type TaskPinView } from './pinCheck.js'
import { comparedOf } from './reasons.js'
import {
  DEPLOYED_RELEASE_PARAMETER,
  RUN_FAMILY,
  SANITIZE_REPOSITORY,
  SANITIZE_RUN_ID_TAG,
  SANITIZE_RUN_TAG,
} from './targets.js'

export interface TaskDocument {
  taskArn: string
  family: string | null
  revision: string | null
  image: string | null
  imageId: string | null
}

export interface TaskTag {
  key: string
  value: string
}

function stringField(value: unknown): string | null {
  if (typeof value === 'string' && value.length > 0) return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

/** The documented `/task` shape. Any other shape returns nulls and fails closed. */
export function parseTaskDocument(body: unknown): TaskDocument {
  const empty: TaskDocument = {
    taskArn: '',
    family: null,
    revision: null,
    image: null,
    imageId: null,
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return empty
  const record = body as Record<string, unknown>
  const containers = Array.isArray(record.Containers) ? record.Containers : []
  const named = containers.find(
    (item) =>
      item !== null && typeof item === 'object' && (item as { name?: unknown }).name === 'sanitize',
  )
  const container = (named ?? containers[0]) as Record<string, unknown> | undefined
  return {
    taskArn: stringField(record.TaskARN) ?? '',
    family: stringField(record.Family),
    revision: stringField(record.Revision),
    image: container === undefined ? null : stringField(container.Image),
    imageId: container === undefined ? null : stringField(container.ImageID),
  }
}

export function taskIdFromArn(taskArn: string): string {
  const id = taskArn.slice(taskArn.lastIndexOf('/') + 1)
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(id) ? id : 'malformed'
}

/** A family, parameter, repository, or document path other than the constant refuses. */
export function assertTaskEnvironment(env: NodeJS.ProcessEnv): void {
  assertConstant(env.SANITIZE_TASK_DEFINITION, RUN_FAMILY)
  assertConstant(env.SANITIZE_DEPLOYED_RELEASE_PARAMETER, DEPLOYED_RELEASE_PARAMETER)
  assertConstant(env.SANITIZE_ECR_REPOSITORY, SANITIZE_REPOSITORY)
  assertNoDocumentOverride(env)
}

export interface TaskPinCheck {
  decision: PinDecision
  taskId: string
  imageId: string | null
  /** `malformed` when the run-id tag is missing or not the run id. Never the raw tag. */
  runIdTag: 'unread' | 'match' | 'malformed'
}

function refused(
  reason: 'pin_unresolved' | 'lookup_failed' | 'run_id_mismatch' | 'sanitize_run_tag',
): PinDecision {
  return {
    outcome: 'refused',
    reason,
    compared: comparedOf({ reason }),
    familyRevision: null,
    digest: null,
  }
}

/**
 * The task-side pin. Does not wait. `deploying` is `api_deploying` immediately.
 * A tag-read error is `lookup_failed` before the clone.
 */
export async function checkTaskPin(input: {
  env: NodeJS.ProcessEnv
  runId: string
  readTaskDocument: () => Promise<TaskDocument>
  listTaskTags: (taskArn: string) => Promise<readonly TaskTag[]>
  resolvePin: (task: TaskPinView) => Promise<{ decision: PinDecision }>
}): Promise<TaskPinCheck> {
  try {
    assertTaskEnvironment(input.env)
  } catch {
    return {
      decision: refused('pin_unresolved'),
      taskId: 'malformed',
      imageId: null,
      runIdTag: 'unread',
    }
  }
  const document = await input.readTaskDocument()
  const taskId = taskIdFromArn(document.taskArn)
  let tags: readonly TaskTag[]
  try {
    if (document.taskArn === '') throw new PinLookupError()
    tags = await input.listTaskTags(document.taskArn)
  } catch {
    return {
      decision: refused('lookup_failed'),
      taskId,
      imageId: document.imageId,
      runIdTag: 'unread',
    }
  }
  let resolved: { decision: PinDecision }
  try {
    resolved = await input.resolvePin({
      family: document.family,
      revision: document.revision,
      image: document.image,
      imageId: document.imageId,
    })
  } catch {
    return {
      decision: refused('lookup_failed'),
      taskId,
      imageId: document.imageId,
      runIdTag: 'unread',
    }
  }
  if (resolved.decision.outcome !== 'allowed') {
    return { decision: resolved.decision, taskId, imageId: document.imageId, runIdTag: 'unread' }
  }
  return tagged(resolved.decision, tags, input.runId, taskId, document.imageId)
}

function tagged(
  decision: PinDecision,
  tags: readonly TaskTag[],
  runId: string,
  taskId: string,
  imageId: string | null,
): TaskPinCheck {
  const runTag = tags.find((tag) => tag.key === SANITIZE_RUN_ID_TAG)?.value
  if (runTag === undefined || runTag !== runId || !RUN_ID_PATTERN.test(runTag)) {
    return {
      decision: {
        ...decision,
        outcome: 'refused',
        reason: 'run_id_mismatch',
        compared: { ...decision.compared, reason: 'run_id_mismatch' },
      },
      taskId,
      imageId,
      runIdTag: 'malformed',
    }
  }
  const sanitize = tags.find((tag) => tag.key === SANITIZE_RUN_TAG)?.value
  if (sanitize !== 'true') {
    return {
      decision: {
        ...decision,
        outcome: 'refused',
        reason: 'sanitize_run_tag',
        compared: { ...decision.compared, reason: 'sanitize_run_tag' },
      },
      taskId,
      imageId,
      runIdTag: 'match',
    }
  }
  return { decision, taskId, imageId, runIdTag: 'match' }
}
