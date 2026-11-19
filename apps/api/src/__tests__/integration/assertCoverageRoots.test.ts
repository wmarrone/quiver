import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

type RootsModule = {
  normalizeCoverageKeys: (
    coverage: Record<string, unknown>,
    workspace: string,
  ) => Record<string, unknown>
}

async function loadRoots(): Promise<RootsModule> {
  return import(
    pathToFileURL(path.resolve(__dirname, '../../../scripts/assertCoverageRoots.ts')).href
  )
}

describe('normalizeCoverageKeys', () => {
  it('rewrites workspace-absolute keys to one relative root', async () => {
    const { normalizeCoverageKeys } = await loadRoots()
    const coverage = {
      '/work/repo/apps/api/src/a.ts': { s: { 0: 1 } },
      'apps/api/src/b.ts': { s: { 0: 2 } },
    }
    expect(normalizeCoverageKeys(coverage, '/work/repo')).toEqual({
      'apps/api/src/a.ts': { s: { 0: 1 } },
      'apps/api/src/b.ts': { s: { 0: 2 } },
    })
  })

  it('rejects a key outside the workspace', async () => {
    const { normalizeCoverageKeys } = await loadRoots()
    expect(() => normalizeCoverageKeys({ '/other/a.ts': {} }, '/work/repo')).toThrow(/workspace/)
  })
})
