import { readFileSync, writeFileSync } from 'node:fs'

type CoverageJson = Record<string, unknown>

/** Rewrite absolute coverage keys to repo-relative paths under one workspace root. */
export function normalizeCoverageKeys(coverage: CoverageJson, workspace: string): CoverageJson {
  const root = workspace.endsWith('/') ? workspace.slice(0, -1) : workspace
  const prefix = `${root}/`
  const normalized: CoverageJson = {}
  for (const [key, value] of Object.entries(coverage)) {
    if (key.startsWith(prefix)) {
      normalized[key.slice(prefix.length)] = value
      continue
    }
    if (key.startsWith('/')) {
      throw new Error('coverage key is outside the workspace')
    }
    normalized[key] = value
  }
  return normalized
}

function main(): void {
  const workspace = process.argv[2]
  const files = process.argv.slice(3)
  if (workspace == null || workspace.length === 0 || files.length === 0) {
    console.error('usage: assertCoverageRoots.ts <workspace> <coverage-final.json> ...')
    process.exit(2)
  }
  for (const file of files) {
    const coverage = JSON.parse(readFileSync(file, 'utf8')) as CoverageJson
    const normalized = normalizeCoverageKeys(coverage, workspace)
    writeFileSync(file, `${JSON.stringify(normalized)}\n`)
  }
}

const invokedDirectly = process.argv[1]?.endsWith('assertCoverageRoots.ts')
if (invokedDirectly) main()
