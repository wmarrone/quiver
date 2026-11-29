import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BaseSequencer } from 'vitest/node'
import type { TestSpecification } from 'vitest/node'
import { integrationShardSplit } from './src/ci/integrationShardDurations'
import { repoRelativeModule, selectIntegrationShard } from './src/ci/integrationShardSplit'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export class IntegrationDurationSequencer extends BaseSequencer {
  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard
    if (shard == null) return files
    const selected = new Set(
      selectIntegrationShard(
        files.map((file) => file.moduleId),
        shard.index,
        shard.count,
        integrationShardSplit,
        repoRoot,
      ),
    )
    const byRelative = new Map(
      files.map((file) => [repoRelativeModule(file.moduleId, repoRoot), file]),
    )
    return [...selected].map((rel) => {
      const file = byRelative.get(rel)
      if (file == null) throw new Error(`integration shard lost ${rel}`)
      return file
    })
  }

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const rank = new Map(integrationShardSplit.files.map((file, index) => [file.path, index]))
    return [...files].sort(
      (left, right) =>
        (rank.get(repoRelativeModule(left.moduleId, repoRoot)) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(repoRelativeModule(right.moduleId, repoRoot)) ?? Number.MAX_SAFE_INTEGER),
    )
  }
}
