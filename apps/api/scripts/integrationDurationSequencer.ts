import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BaseSequencer } from 'vitest/node'
import type { TestSpecification } from 'vitest/node'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const splitPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'integrationShardDurations.json',
)

export type IntegrationShardFile = {
  path: string
  ms: number
  shard: 1 | 2
}

type IntegrationShardSplit = {
  measuredRun: string
  workers: number
  files: IntegrationShardFile[]
}

export function loadIntegrationShardSplit(): IntegrationShardSplit {
  const parsed = JSON.parse(readFileSync(splitPath, 'utf8')) as IntegrationShardSplit
  if (!Array.isArray(parsed.files) || parsed.files.length === 0) {
    throw new Error('integration shard split has no files')
  }
  return parsed
}

export function repoRelativeModule(moduleId: string, root = repoRoot): string {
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
  split: IntegrationShardSplit = loadIntegrationShardSplit(),
  root = repoRoot,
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

export class IntegrationDurationSequencer extends BaseSequencer {
  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard
    if (shard == null) return files
    const selected = new Set(
      selectIntegrationShard(
        files.map((file) => file.moduleId),
        shard.index,
        shard.count,
      ),
    )
    const byRelative = new Map(files.map((file) => [repoRelativeModule(file.moduleId), file]))
    return [...selected].map((rel) => {
      const file = byRelative.get(rel)
      if (file == null) throw new Error(`integration shard lost ${rel}`)
      return file
    })
  }

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const split = loadIntegrationShardSplit()
    const rank = new Map(split.files.map((file, index) => [file.path, index]))
    return [...files].sort(
      (left, right) =>
        (rank.get(repoRelativeModule(left.moduleId)) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(repoRelativeModule(right.moduleId)) ?? Number.MAX_SAFE_INTEGER),
    )
  }
}
