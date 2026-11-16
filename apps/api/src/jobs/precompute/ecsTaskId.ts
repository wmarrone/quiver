/**
 * Last segment of the ECS task ARN. A failed lookup is null and never
 * changes what the job recomputes. The account id is not kept.
 */
export async function readEcsTaskId(): Promise<string | null> {
  const base = process.env.ECS_CONTAINER_METADATA_URI_V4
  if (base == null || base.length === 0) return null
  try {
    const response = await fetch(`${base}/task`, { signal: AbortSignal.timeout(500) })
    if (!response.ok) return null
    const body = (await response.json()) as { TaskARN?: unknown }
    if (typeof body.TaskARN !== 'string' || body.TaskARN.length === 0) return null
    const id = body.TaskARN.split('/').pop()
    return id != null && id.length > 0 ? id : null
  } catch {
    return null
  }
}
