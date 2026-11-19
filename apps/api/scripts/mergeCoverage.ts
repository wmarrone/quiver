import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(fileURLToPath(import.meta.url))

type CoverageMap = {
  merge: (data: unknown) => void
  toJSON: () => Record<string, unknown>
}

const { createCoverageMap } = require('istanbul-lib-coverage') as {
  createCoverageMap: (data?: unknown) => CoverageMap
}

/**
 * V8 assigns branch ids per process, so adding counts by id mixes different
 * branches. Istanbul merges by source location, which is what one process
 * produces when it sees every shard's hits together.
 */
export function mergeCoverage(parts: readonly unknown[]): Record<string, unknown> {
  const map = createCoverageMap({})
  for (const part of parts) map.merge(part)
  return map.toJSON()
}
