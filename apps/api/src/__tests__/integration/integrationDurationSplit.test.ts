import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { integrationShardSplit } from '../../ci/integrationShardDurations'
import { selectIntegrationShard } from '../../ci/integrationShardSplit'

function filesTheIntegrationConfigCollects(root: string): string[] {
  const source = readFileSync(path.join(root, 'apps/api/vitest.integration.config.ts'), 'utf8')
  const quoted = [...source.matchAll(/'([^']+\.test\.ts)'/g)].map((match) => match[1] ?? '')
  const literals = quoted.filter((file) => !file.includes('*'))
  const globs = quoted.filter((file) => file.includes('*'))
  const expanded = globs.flatMap((pattern) => globSync(pattern, { cwd: root }))
  return [...new Set([...literals, ...expanded])]
}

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

  it('names every file the integration config collects', () => {
    const root = path.resolve(__dirname, '../../../../../')
    const listed = new Set(integrationShardSplit.files.map((file) => file.path))
    const missing = filesTheIntegrationConfigCollects(root).filter((file) => !listed.has(file))
    expect(missing).toEqual([])
  })

  it('rejects a file the measured split does not name', () => {
    expect(() => selectIntegrationShard(['tests/integration/not-measured.test.ts'], 1, 2)).toThrow(
      /not in the duration split/,
    )
  })
})
