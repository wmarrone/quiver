import {
  DescribeTasksCommand,
  ListTasksCommand,
  type ECSClient,
  type Task,
} from '@aws-sdk/client-ecs'

export interface TaskView {
  runId: string
  taskArn: string
  family: string
  lastStatus: string
  stoppedAt: number | null
  stoppingAt: number | null
  /** When the task was created. Absent or null when the describe did not include a time. */
  createdAt?: number | null
  /** The task definition revision the task runs, so its log settings can be read. */
  definition?: string
  /** True when the task carries `quiver:sanitize-run=true`. Only a describe with tags knows. */
  sanitizeRun?: boolean
}

export interface CloneMatch {
  lookup: 'ok' | 'failed'
  matched: 'none' | 'running' | 'stopped' | 'stopping' | 'starting'
  stoppedAt: number | null
  stoppingAt: number | null
  taskArn: string | null
}

function familyOf(arn: string | undefined): string {
  if (arn === undefined || arn.length === 0) return ''
  const name = arn.slice(arn.lastIndexOf('/') + 1)
  const colon = name.indexOf(':')
  return colon < 0 ? name : name.slice(0, colon)
}

function runIdOf(task: Task): string {
  const tagged = task.tags?.find((tag) => tag.key === 'quiver:run-id')?.value
  if (tagged !== undefined && tagged.length > 0) return tagged
  const env = task.overrides?.containerOverrides?.[0]?.environment ?? []
  return env.find((item) => item.name === 'SANITIZE_RUN_ID')?.value ?? ''
}

async function listStatus(
  ecs: ECSClient,
  cluster: string,
  desiredStatus: 'RUNNING' | 'STOPPED',
): Promise<string[]> {
  const arns: string[] = []
  let nextToken: string | undefined
  do {
    const listed = await ecs.send(
      new ListTasksCommand({
        cluster,
        startedBy: 'quiver-sanitize-run',
        desiredStatus,
        nextToken,
      }),
    )
    arns.push(...(listed.taskArns ?? []))
    nextToken = listed.nextToken
  } while (nextToken !== undefined && nextToken.length > 0)
  return arns
}

function viewOf(task: Task): TaskView {
  return {
    runId: runIdOf(task),
    taskArn: task.taskArn ?? '',
    family: familyOf(task.taskDefinitionArn),
    lastStatus: task.lastStatus ?? '',
    stoppedAt: task.stoppedAt?.getTime() ?? null,
    stoppingAt: task.stoppingAt?.getTime() ?? null,
    createdAt: task.createdAt?.getTime() ?? null,
    definition: task.taskDefinitionArn ?? '',
    sanitizeRun: task.tags?.some(
      (tag) => tag.key === 'quiver:sanitize-run' && tag.value === 'true',
    ),
  }
}

/** Running and stopped tasks, paginated, described in batches of 100. A failures entry fails the lookup. */
export async function listRunTasks(
  ecs: ECSClient,
  cluster: string,
  family: string,
): Promise<TaskView[] | 'failed'> {
  try {
    const running = await listStatus(ecs, cluster, 'RUNNING')
    const stopped = await listStatus(ecs, cluster, 'STOPPED')
    const arns = [...new Set([...running, ...stopped])]
    const views: TaskView[] = []
    for (let index = 0; index < arns.length; index += 100) {
      const described = await ecs.send(
        new DescribeTasksCommand({
          cluster,
          tasks: arns.slice(index, index + 100),
          include: ['TAGS'],
        }),
      )
      if ((described.failures ?? []).length > 0) return 'failed'
      for (const task of described.tasks ?? []) views.push(viewOf(task))
    }
    return views.filter((task) => task.family === family && task.runId.length > 0)
  } catch {
    return 'failed'
  }
}

/** Match a clone to its run task. The reaper family is not a run. */
export function matchClone(tasks: TaskView[] | 'failed', runId: string | undefined): CloneMatch {
  if (tasks === 'failed') {
    return { lookup: 'failed', matched: 'none', stoppedAt: null, stoppingAt: null, taskArn: null }
  }
  const task = tasks.find((item) => item.runId === runId)
  if (!task) {
    return { lookup: 'ok', matched: 'none', stoppedAt: null, stoppingAt: null, taskArn: null }
  }
  if (task.lastStatus === 'RUNNING') {
    return {
      lookup: 'ok',
      matched: 'running',
      stoppedAt: null,
      stoppingAt: null,
      taskArn: task.taskArn,
    }
  }
  if (task.lastStatus === 'STOPPED') {
    return {
      lookup: 'ok',
      matched: 'stopped',
      stoppedAt: task.stoppedAt,
      stoppingAt: null,
      taskArn: task.taskArn,
    }
  }
  if (
    task.lastStatus === 'STOPPING' ||
    task.lastStatus === 'DEACTIVATING' ||
    task.lastStatus === 'DEPROVISIONING'
  ) {
    return {
      lookup: 'ok',
      matched: 'stopping',
      stoppedAt: null,
      stoppingAt: task.stoppingAt,
      taskArn: task.taskArn,
    }
  }
  return {
    lookup: 'ok',
    matched: 'starting',
    stoppedAt: null,
    stoppingAt: null,
    taskArn: task.taskArn,
  }
}
