import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fetch, reap, restore, run, start, transform } from '../cli.js'
import {
  APPROVED_APPLICATION_ROUTES,
  addedRouteKeys,
  coupledRouteFiles,
  couplesSanitizer,
  resolveComparisonBase,
  routeFileImportsSanitizer,
  routeRegistrationsAdded,
  unapprovedApplicationRoutes,
} from './comparisonBase.js'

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

  it('treats a guard edit as the same route and a new path as an added route', () => {
    const before = "r.get('/portfolio/worklist', portfolio, phi, c.getWorklist)\n"
    const edited = "r.get('/portfolio/worklist', portfolio, c.getWorklist)\n"
    expect(addedRouteKeys(before, edited)).toEqual([])
    const multiline = `${edited}r.post(\n  '/portfolio/worklist/export',\n  portfolio,\n  c.export,\n)\n`
    expect(addedRouteKeys(before, multiline)).toEqual(['post /portfolio/worklist/export'])
  })

  it('allows an application route and rejects a sanitizer-coupled route', () => {
    const application = "r.get('/kpi-history', historyGuard, history.getHistory)\n"
    expect(couplesSanitizer(application)).toBe(false)
    expect(addedRouteKeys('', application)).toEqual(['get /kpi-history'])
    const coupled =
      "import { run } from '../../../infra/ops/sanitize/src/cli.js'\n" +
      "r.get('/internal/sanitize', run)\n"
    expect(couplesSanitizer(coupled)).toBe(true)
    expect(addedRouteKeys('', coupled)).toEqual(['get /internal/sanitize'])
    const existing =
      "import { loadMap } from '@quiver/sanitize/map'\nr.get('/kpi-history', historyGuard, history.getHistory)\n"
    expect(addedRouteKeys(application, existing)).toEqual([])
    expect(couplesSanitizer(existing)).toBe(true)
    expect(routeFileImportsSanitizer(application, existing)).toBe(true)
    expect(routeFileImportsSanitizer(application, application)).toBe(false)
  })

  it('rejects a route that is not on the approved inventory', () => {
    expect(unapprovedApplicationRoutes([])).toEqual([])
    expect(
      unapprovedApplicationRoutes([
        'apps/api/src/routes/assistantGrant.ts post /assistant-grant/scope',
      ]),
    ).toEqual(['apps/api/src/routes/assistantGrant.ts post /assistant-grant/scope'])
    expect(
      unapprovedApplicationRoutes(['apps/api/src/routes/extra.ts post /internal/export']),
    ).toEqual(['apps/api/src/routes/extra.ts post /internal/export'])
  })

  it('compares routes added since the comparison base to the approved inventory', () => {
    const base = resolveComparisonBase(repoRoot, process.env)
    const untracked = gitText([
      'ls-files',
      '--others',
      '--exclude-standard',
      '--',
      'apps/api/src/routes',
      'infra/ops/sanitize/src',
    ])
      .trim()
      .split('\n')
      .filter(
        (name) =>
          name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.includes('/__tests__/'),
      )
    expect(untracked).toEqual([])
    expect(coupledRouteFiles(repoRoot, base, 'apps/api/src/routes')).toEqual([])
    expect(routeRegistrationsAdded(repoRoot, base, 'infra/ops/sanitize/src')).toEqual([])
    const added = routeRegistrationsAdded(repoRoot, base, 'apps/api/src/routes').sort()
    expect(added).toEqual([...APPROVED_APPLICATION_ROUTES].sort())
    expect(unapprovedApplicationRoutes(added)).toEqual([])
  })
})
