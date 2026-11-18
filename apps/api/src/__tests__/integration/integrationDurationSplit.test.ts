import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { integrationShardSplit } from '../../ci/integrationShardDurations'
import { selectIntegrationShard } from '../../ci/integrationShardSplit'

const slowFile = 'tests/integration/assistant/assistantMcpKpiHistory.test.ts'

describe('integration duration split', () => {
  it('puts the long CI file on shard 1 and every other measured file on shard 2 once', () => {
    const split = integrationShardSplit
    const paths = split.files.map((file) => file.path)
    expect(new Set(paths).size).toBe(paths.length)
    expect(split.files.filter((file) => file.shard === 1).map((file) => file.path)).toEqual([
      slowFile,
    ])
    expect(split.files.filter((file) => file.shard === 2).length).toBe(paths.length - 1)
    const root = path.resolve(__dirname, '../../../../../')
    for (const file of split.files) {
      expect(file.shard === 1 || file.shard === 2).toBe(true)
      expect(file.ms).toBeGreaterThan(0)
      expect(readFileSync(path.join(root, file.path), 'utf8').length).toBeGreaterThan(0)
    }
    const selected = selectIntegrationShard(paths, 1, 2, split, root)
    expect(selected).toEqual([slowFile])
    expect(selectIntegrationShard(paths, 2, 2, split, root)).toEqual(
      split.files.filter((file) => file.shard === 2).map((file) => file.path),
    )
  })

  it('rejects a file the measured split does not name', () => {
    expect(() => selectIntegrationShard(['tests/integration/not-measured.test.ts'], 1, 2)).toThrow(
      /not in the duration split/,
    )
  })
})
