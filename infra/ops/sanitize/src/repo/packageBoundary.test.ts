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

/**
 * Route registrations whose path is the first argument of `r` or `router`.
 * A path on the next line counts. Another receiver, or a path after a
 * middleware argument, is outside this scanner.
 */
export function routeKeys(source: string): Set<string> {
  const keys = new Set<string>()
  const pattern = /\b(?:r|router)\.(get|post|put|patch|delete|all)\(\s*['"`]([^'"`]+)['"`]/g
  for (const match of source.matchAll(pattern)) {
    keys.add(`${match[1]} ${match[2]}`)
  }
  return keys
}

const SANITIZER_COUPLING =
  /infra\/ops\/sanitize|from ['"]@quiver\/sanitize(?:\/[^'"]*)?['"]|from ['"][^'"]*sanitize\/src/

/** A route file that imports the sanitizer package. An application route does not. */
export function couplesSanitizer(source: string): boolean {
  return SANITIZER_COUPLING.test(source)
}

export function addedRouteKeys(before: string, after: string): string[] {
  const previous = routeKeys(before)
  const added: string[] = []
  for (const key of routeKeys(after)) {
    if (!previous.has(key)) added.push(key)
  }
  return added
}

/**
 * Application routes this branch may add. Anything else fails the master comparison.
 * Drop a route from this set once it is on master.
 */
const APPROVED_APPLICATION_ROUTES = new Set<string>([
  'apps/api/src/routes/cdr.ts get /mapping-impact',
  'apps/api/src/routes/featureAssignments.ts patch /:slug',
  'apps/api/src/routes/featureAssignments.ts post /:slug/revoke',
  'apps/api/src/routes/operator.ts get /orgs',
  'apps/api/src/routes/operator.ts get /orgs/:slug/status',
  'apps/api/src/routes/operator.ts get /security-events',
  'apps/api/src/routes/operator.ts get /security-events/summary',
  'apps/api/src/routes/operator.ts get /status',
  'apps/api/src/routes/operator.ts get /users',
  'apps/api/src/routes/operatorDocs.ts get /search',
  'apps/api/src/routes/orgs.ts get /:slug/feature-holders',
  'apps/api/src/routes/users.ts get /:slug/access',
  'apps/api/src/routes/users.ts get /:slug/access-history',
  'apps/api/src/routes/users.ts get /:slug/memberships/:orgSlug/feature-assignments',
  'apps/api/src/routes/users.ts get /location-options',
  'apps/api/src/routes/users.ts post /:slug/memberships/:orgSlug/feature-assignments',
  'apps/api/src/routes/vcp.ts get /planner/bind-targets',
])

export function unapprovedApplicationRoutes(added: readonly string[]): string[] {
  return added.filter((key) => !APPROVED_APPLICATION_ROUTES.has(key))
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

  it('compares new routes to master and rejects sanitizer coupling', () => {
    const base = baseRef()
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
    expect(coupledRouteFiles(base, 'apps/api/src/routes')).toEqual([])
    expect(routeRegistrationsAdded(base, 'infra/ops/sanitize/src')).toEqual([])
    const added = routeRegistrationsAdded(base, 'apps/api/src/routes').sort()
    expect(added).toEqual([...APPROVED_APPLICATION_ROUTES].sort())
    expect(unapprovedApplicationRoutes(added)).toEqual([])
  })
})

function changedSources(base: string, root: string): string[] {
  return gitText(['diff', '--name-only', base, '--', root])
    .trim()
    .split('\n')
    .filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.includes('/__tests__/'),
    )
}

function fileAt(base: string, name: string): string {
  try {
    return gitText(['show', `${base}:${name}`])
  } catch {
    return ''
  }
}

/** A changed route file that imports the sanitizer, including one that adds no route. */
export function routeFileImportsSanitizer(before: string, after: string): boolean {
  if (!couplesSanitizer(after)) return false
  return (
    couplesSanitizer(before) ||
    routeKeys(after).size > 0 ||
    addedRouteKeys(before, after).length > 0
  )
}

function coupledRouteFiles(base: string, root: string): string[] {
  const coupled: string[] = []
  for (const name of changedSources(base, root)) {
    const before = fileAt(base, name)
    const after = readFileSync(join(repoRoot, name), 'utf8')
    if (routeFileImportsSanitizer(before, after)) coupled.push(name)
  }
  return coupled
}

function routeRegistrationsAdded(base: string, root: string): string[] {
  const added: string[] = []
  for (const name of changedSources(base, root)) {
    const after = readFileSync(join(repoRoot, name), 'utf8')
    for (const key of addedRouteKeys(fileAt(base, name), after)) added.push(`${name} ${key}`)
  }
  return added
}
