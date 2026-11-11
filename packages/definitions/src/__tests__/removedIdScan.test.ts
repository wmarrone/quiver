import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REMOVED_DEFINITION_IDS } from '../removedDefinitionIds.js'

const repoRoot = resolve(__dirname, '../../../..')
const scannedRoots = ['apps', 'packages', 'docs']
const allowed = new Set([
  'packages/definitions/src/removedDefinitionIds.ts',
  'docs/metric-definitions.md',
  'apps/api/content/operator-docs/metric-definitions.md',
])

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'coverage') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path))
    else if (/\.(tsx?|md|json)$/.test(name)) files.push(path)
  }
  return files
}

describe('removed definition ids', () => {
  it('appear only in the allowlist and the generated docs', () => {
    const needles = REMOVED_DEFINITION_IDS.flatMap((item) => [item.id, item.oldLabel])
    const hits: string[] = []
    for (const root of scannedRoots) {
      for (const file of sourceFiles(join(repoRoot, root))) {
        const rel = relative(repoRoot, file)
        if (allowed.has(rel)) continue
        const text = readFileSync(file, 'utf8')
        for (const needle of needles) {
          if (text.includes(needle)) hits.push(`${rel}: ${needle}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})
