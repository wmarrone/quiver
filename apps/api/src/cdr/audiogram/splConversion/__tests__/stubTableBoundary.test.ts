import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUDG_REFERENCE_TABLE_SHA256 } from '../referenceTable'

const repoRoot = path.resolve(__dirname, '../../../../../../..')

function collectProductionSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (
      entry === '__tests__' ||
      entry === 'node_modules' ||
      entry === 'dist' ||
      entry === 'coverage'
    ) {
      continue
    }
    const full = path.join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      out.push(...collectProductionSourceFiles(full))
      continue
    }
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(entry)) continue
    if (/\.(test|spec)\.(ts|tsx|js|mjs|cjs)$/.test(entry)) continue
    out.push(full)
  }
  return out
}

describe('stub reference table boundary', () => {
  it('QVR-75-AC24: no production module imports the stub fixture', () => {
    const roots = [
      path.join(repoRoot, 'apps/api/src'),
      path.join(repoRoot, 'packages'),
      path.join(repoRoot, 'apps/web/src'),
    ]
    const offenders: string[] = []
    for (const root of roots) {
      for (const file of collectProductionSourceFiles(root)) {
        const contents = readFileSync(file, 'utf8')
        if (contents.includes('stubReferenceTable') || contents.includes('stub_not_a_standard')) {
          offenders.push(path.relative(repoRoot, file))
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('QVR-75-AC24: pinned reference table hash is null', () => {
    expect(AUDG_REFERENCE_TABLE_SHA256).toBeNull()
  })
})
