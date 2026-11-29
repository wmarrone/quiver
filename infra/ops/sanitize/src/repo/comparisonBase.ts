import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Comparison base for the package-boundary route inventory.
 * The base is a commit other than HEAD: the push `before` SHA or the first
 * parent on a mainline tip, and the merge-base with mainline everywhere else.
 * Callers pass `env` so a master-push runner does not reclassify a fixture.
 */
const SHA40 = /^[0-9a-f]{40}$/
const ZERO_SHA = /^0{40}$/

export class NoDistinctBaseError extends Error {
  constructor(detail: string) {
    super(`no distinct comparison base: ${detail}. An empty diff against HEAD is not a pass.`)
    this.name = 'NoDistinctBaseError'
  }
}

function gitOut(repo: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function gitOk(repo: string, args: readonly string[]): boolean {
  try {
    gitOut(repo, args)
    return true
  } catch {
    return false
  }
}

export function resolveComparisonBase(repo: string, env: NodeJS.ProcessEnv): string {
  const head = gitOut(repo, ['rev-parse', 'HEAD'])
  if (isMasterTip(repo, head, env)) return baseForMasterTip(repo, head, env)
  return baseForFeature(repo, head)
}

function isMasterTip(repo: string, head: string, env: NodeJS.ProcessEnv): boolean {
  if (env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_REF === 'refs/heads/master') return true
  const mainline = refSha(repo, 'origin/master') ?? refSha(repo, 'master')
  return mainline === head
}

function refSha(repo: string, name: string): string | undefined {
  const rev = `${name}^{commit}`
  if (!gitOk(repo, ['rev-parse', '--verify', '--quiet', rev])) return undefined
  return gitOut(repo, ['rev-parse', rev])
}

function baseForMasterTip(repo: string, head: string, env: NodeJS.ProcessEnv): string {
  const before = pushBefore(repo, head, env)
  if (before) return before
  const parentRev = `${head}^1`
  if (!gitOk(repo, ['rev-parse', '--verify', '--quiet', parentRev])) {
    throw new NoDistinctBaseError(
      `master tip ${head} has no push-before commit and no first parent`,
    )
  }
  return gitOut(repo, ['rev-parse', parentRev])
}

function pushBefore(repo: string, head: string, env: NodeJS.ProcessEnv): string | undefined {
  if (env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REF !== 'refs/heads/master') return undefined
  const sha = readPushBefore(env)
  if (!sha || sha === head) return undefined
  if (!gitOk(repo, ['cat-file', '-e', `${sha}^{commit}`])) return undefined
  if (!gitOk(repo, ['merge-base', '--is-ancestor', sha, head])) return undefined
  return sha
}

function readPushBefore(env: NodeJS.ProcessEnv): string | undefined {
  const eventPath = env.GITHUB_EVENT_PATH
  if (!eventPath) return undefined
  try {
    const payload = JSON.parse(readFileSync(eventPath, 'utf8')) as { before?: unknown }
    const before = payload.before
    if (typeof before !== 'string' || !SHA40.test(before) || ZERO_SHA.test(before)) return undefined
    return before
  } catch {
    return undefined
  }
}

function baseForFeature(repo: string, head: string): string {
  const mainline = refSha(repo, 'origin/master') ?? refSha(repo, 'master')
  if (!mainline) {
    throw new NoDistinctBaseError(`no origin/master or master ref while HEAD is ${head}`)
  }
  let base = ''
  try {
    base = gitOut(repo, ['merge-base', head, mainline])
  } catch {
    throw new NoDistinctBaseError(
      `merge-base of HEAD ${head} and mainline ${mainline} failed. The checkout may be too shallow to see a shared history.`,
    )
  }
  if (base && base !== head) return base
  throw new NoDistinctBaseError(
    `merge-base of HEAD ${head} and mainline ${mainline} is ${base || 'empty'}, which is not a different commit`,
  )
}

/** Route registrations whose path is the first argument of `r` or `router`. */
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
 * Application routes this branch may add. Anything else fails the comparison.
 * Drop a route from this set once it is on master. The entries are the pin
 * already on master; QVR-264 does not edit them.
 */
export const APPROVED_APPLICATION_ROUTES = new Set<string>([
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

/** A changed route file that imports the sanitizer, including one that adds no route. */
export function routeFileImportsSanitizer(before: string, after: string): boolean {
  if (!couplesSanitizer(after)) return false
  return (
    couplesSanitizer(before) ||
    routeKeys(after).size > 0 ||
    addedRouteKeys(before, after).length > 0
  )
}

function changedSources(repo: string, base: string, root: string): string[] {
  return gitOut(repo, ['diff', '--name-only', base, '--', root])
    .split('\n')
    .filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.includes('/__tests__/'),
    )
}

function fileAt(repo: string, base: string, name: string): string {
  try {
    return execFileSync('git', ['show', `${base}:${name}`], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    return ''
  }
}

export function coupledRouteFiles(repo: string, base: string, root: string): string[] {
  const coupled: string[] = []
  for (const name of changedSources(repo, base, root)) {
    const before = fileAt(repo, base, name)
    const after = readFileSync(join(repo, name), 'utf8')
    if (routeFileImportsSanitizer(before, after)) coupled.push(name)
  }
  return coupled
}

export function routeRegistrationsAdded(repo: string, base: string, root: string): string[] {
  const added: string[] = []
  for (const name of changedSources(repo, base, root)) {
    const after = readFileSync(join(repo, name), 'utf8')
    for (const key of addedRouteKeys(fileAt(repo, base, name), after)) added.push(`${name} ${key}`)
  }
  return added
}
