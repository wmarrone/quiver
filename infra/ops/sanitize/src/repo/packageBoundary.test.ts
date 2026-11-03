import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fetch, reap, restore, run, start, transform } from '../cli.js'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const srcRoot = join(repoRoot, 'infra/ops/sanitize/src')
const testCall = /\b(?:it|describe|test|beforeEach|afterEach|beforeAll|afterAll)\s*\(/
const functionStart = /\bfunction\b|=>\s*\{/

function sourceFiles(dir: string): string[] {
  const found: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path))
    else if (name.endsWith('.ts')) found.push(path)
  }
  return found
}

function codeOnly(line: string): string {
  const noComment = line.replace(/\/\/.*$/, '')
  const noStrings = noComment.replace(
    /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g,
    "''",
  )
  return noStrings.replace(/\/(?:\\.|[^/\n])+\/[dgimsuy]*/g, '')
}

function braceDelta(line: string): number {
  const code = codeOnly(line)
  return (code.match(/\{/g) ?? []).length - (code.match(/\}/g) ?? []).length
}

function spansOver(lines: string[], limit: number): string | undefined {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (!functionStart.test(line) || testCall.test(line)) continue
    let depth = 0
    let seen = false
    for (let end = index; end < lines.length; end += 1) {
      depth += braceDelta(lines[end] ?? '')
      if (codeOnly(lines[end] ?? '').includes('{')) seen = true
      if (!seen || depth > 0) continue
      const span = end - index + 1
      if (span > limit) return `${index + 1} ${line.trim()} (${span})`
      break
    }
  }
  return undefined
}

function gitText(args: readonly string[]): string {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' })
}

function hasRef(name: string): boolean {
  try {
    gitText(['rev-parse', '--verify', '--quiet', name])
    return true
  } catch {
    return false
  }
}

function baseRef(): string {
  for (const name of ['origin/master', 'master']) {
    if (hasRef(name)) return name
  }
  throw new Error('no master ref')
}

describe('package boundary (QVR-19-AC10, QVR-19-AC21, QVR-20-AC16)', () => {
  it('exports the CLI commands and does not import Express, the API, or the API client', () => {
    expect(typeof run).toBe('function')
    expect(typeof start).toBe('function')
    expect(typeof reap).toBe('function')
    expect(typeof restore).toBe('function')
    expect(typeof fetch).toBe('function')
    expect(typeof transform).toBe('function')
    const banned =
      /from ['"](?:express|@quiver\/api-client)['"]|from ['"][^'"]*(?:apps\/api|packages\/api-client)/
    for (const path of sourceFiles(srcRoot)) {
      if (path.endsWith('packageBoundary.test.ts')) continue
      expect(readFileSync(path, 'utf8')).not.toMatch(banned)
    }
  })

  it('runs the integration config one file at a time', () => {
    const config = readFileSync(
      join(repoRoot, 'infra/ops/sanitize/vitest.integration.config.ts'),
      'utf8',
    )
    expect(config).toContain('fileParallelism: false')
  })

  it('keeps every source file within 500 lines and every function within 60', () => {
    for (const path of sourceFiles(srcRoot)) {
      const lines = readFileSync(path, 'utf8').split('\n')
      expect(lines.length, relative(srcRoot, path)).toBeLessThanOrEqual(500)
      expect(spansOver(lines, 60), relative(srcRoot, path)).toBeUndefined()
    }
  })

  it('adds no route under apps/api/src/routes', () => {
    const base = baseRef()
    // QVR-123 edits the existing MCP router and its test. An exemption applies
    // only to a path that already exists on the base, so a new route file still fails.
    const allowedExisting = [
      'apps/api/src/routes/assistantMcp.ts',
      'apps/api/src/routes/__tests__/assistantRoutes.test.ts',
      'apps/api/src/routes/assistantAuth.ts',
      'apps/api/src/routes/assistantPages.ts',
      'apps/api/src/routes/assistantOauthToken.ts',
      'apps/api/src/routes/assistantGrant.ts',
      'apps/api/src/routes/__tests__/assistantConnectConsentToken.test.ts',
      'apps/api/src/routes/__tests__/assistantSetupStatus.test.ts',
    ]
    for (const path of allowedExisting) {
      gitText(['cat-file', '-e', `${base}:${path}`])
    }
    const allowed = new Set(allowedExisting)
    const diff = gitText(['diff', '--name-only', base, '--', 'apps/api/src/routes'])
    const untracked = gitText([
      'ls-files',
      '--others',
      '--exclude-standard',
      '--',
      'apps/api/src/routes',
    ])
    const unexpected = `${diff}${untracked}`
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !allowed.has(line))
    expect(unexpected.join('\n')).toBe('')
  })
})
