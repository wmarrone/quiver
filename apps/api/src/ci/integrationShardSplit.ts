import path from 'node:path'
import {
  integrationShardSplit,
  type IntegrationShardFile,
  type IntegrationShardSplit,
} from './integrationShardDurations'

export function repoRelativeModule(moduleId: string, root: string): string {
  const withoutQuery = moduleId.split('?')[0] ?? moduleId
  const absolute = path.isAbsolute(withoutQuery) ? withoutQuery : path.resolve(root, withoutQuery)
  return path.relative(root, absolute).split(path.sep).join('/')
}

/**
 * Shard 1 is the file whose measured CI time is longer than the other files
 * combined. Vitest's hash split put that file on a worker that also ran other
 * files, so the shard waited for both. This split leaves that worker free.
 */
export function selectIntegrationShard(
  moduleIds: readonly string[],
  shardIndex: number,
  shardCount: number,
  split: IntegrationShardSplit = integrationShardSplit,
  root = process.cwd(),
): string[] {
  if (shardCount !== 2 || (shardIndex !== 1 && shardIndex !== 2)) {
    throw new Error(
      `integration duration split expects shard 1/2 or 2/2, got ${shardIndex}/${shardCount}`,
    )
  }
  const byPath = new Map<string, IntegrationShardFile>()
  for (const file of split.files) {
    if (byPath.has(file.path)) throw new Error(`integration shard split repeats ${file.path}`)
    byPath.set(file.path, file)
  }
  const selected: string[] = []
  for (const moduleId of moduleIds) {
    const rel = repoRelativeModule(moduleId, root)
    const file = byPath.get(rel)
    if (file == null) throw new Error(`integration file is not in the duration split: ${rel}`)
    if (file.shard === shardIndex) selected.push(rel)
  }
  const rank = new Map(split.files.map((file, index) => [file.path, index]))
  selected.sort((left, right) => (rank.get(left) ?? 0) - (rank.get(right) ?? 0))
  return selected
}
