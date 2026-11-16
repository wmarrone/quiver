import { ListTasksCommand, type ECSClient } from '@aws-sdk/client-ecs'

/** Every run task is started with this label. The hourly reap task is not, so it never counts. */
export const RUN_STARTED_BY = 'quiver-sanitize-run'

export interface TaskIdentity {
  cluster: string
  taskArn: string
}

/**
 * Run tasks the cluster wants running. A task that is provisioning or pending still has a desired
 * status of RUNNING, so one call covers RUNNING and PENDING. IAM: read-only `ecs:ListTasks`,
 * scoped to the sanitize cluster.
 */
export async function liveRunTasks(ecs: ECSClient, cluster: string): Promise<string[]> {
  const arns: string[] = []
  let nextToken: string | undefined
  do {
    const page = await ecs.send(
      new ListTasksCommand({
        cluster,
        startedBy: RUN_STARTED_BY,
        desiredStatus: 'RUNNING',
        nextToken,
      }),
    )
    arns.push(...(page.taskArns ?? []))
    nextToken = page.nextToken
  } while (nextToken)
  return arns
}

/** `start` side of the one-live-run rule. */
export async function assertNoLiveRun(ecs: ECSClient, cluster: string): Promise<void> {
  if ((await liveRunTasks(ecs, cluster)).length > 0) {
    throw new Error('a sanitize run is already live; wait for it to end or stop it')
  }
}

/** The task side of the one-live-run rule: no run task but this one. */
export async function assertSoleRunTask(ecs: ECSClient, self: TaskIdentity): Promise<void> {
  const others = (await liveRunTasks(ecs, self.cluster)).filter((arn) => arn !== self.taskArn)
  if (others.length > 0) {
    throw new Error('another sanitize run task is live; refusing to start a second run')
  }
}

export type MetadataFetch = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>

/**
 * Which task and cluster this is, from the ECS container metadata endpoint. If it cannot be read
 * the run refuses: without its own ARN the task cannot tell itself from another run.
 */
export async function readTaskIdentity(
  env: NodeJS.ProcessEnv = process.env,
  get: MetadataFetch = fetch,
): Promise<TaskIdentity> {
  const refusal = new Error('cannot read the ECS task metadata; refusing to run')
  const base = env.ECS_CONTAINER_METADATA_URI_V4
  if (!base) throw refusal
  try {
    const response = await get(`${base}/task`)
    if (!response.ok) throw refusal
    const body = (await response.json()) as { Cluster?: unknown; TaskARN?: unknown }
    if (typeof body.Cluster !== 'string' || typeof body.TaskARN !== 'string') throw refusal
    if (body.Cluster.length === 0 || body.TaskARN.length === 0) throw refusal
    return { cluster: body.Cluster, taskArn: body.TaskARN }
  } catch {
    throw refusal
  }
}
