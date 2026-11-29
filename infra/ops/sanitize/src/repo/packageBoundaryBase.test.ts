import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  NoDistinctBaseError,
  coupledRouteFiles,
  resolveComparisonBase,
  routeRegistrationsAdded,
  unapprovedApplicationRoutes,
} from './comparisonBase.js'

const keptRepos: string[] = []

function gitFixture(repo: string, args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function initFixture(): string {
  const repo = mkdtempSync(join(tmpdir(), 'qvr264-'))
  keptRepos.push(repo)
  gitFixture(repo, ['init', '-q', '-b', 'master'])
  gitFixture(repo, ['config', 'user.email', 'boundary@example.com'])
  gitFixture(repo, ['config', 'user.name', 'Boundary'])
  gitFixture(repo, ['config', 'commit.gpgsign', 'false'])
  return repo
}

function commitAll(repo: string, message: string): string {
  gitFixture(repo, ['add', '-A'])
  gitFixture(repo, ['commit', '-q', '-m', message])
  return gitFixture(repo, ['rev-parse', 'HEAD'])
}

function commitRoute(repo: string, file: string, path: string): string {
  const dir = join(repo, 'apps/api/src/routes')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, file), `r.get('${path}', handler)\n`)
  return commitAll(repo, file)
}

function setOriginMaster(repo: string, sha: string): void {
  gitFixture(repo, ['update-ref', 'refs/remotes/origin/master', sha])
}

function addedUnapproved(repo: string, base: string): string[] {
  return unapprovedApplicationRoutes(
    routeRegistrationsAdded(repo, base, 'apps/api/src/routes'),
  ).sort()
}

function eventEnv(repo: string, body: string, ref = 'refs/heads/master'): NodeJS.ProcessEnv {
  const path = join(repo, 'push-event.json')
  writeFileSync(path, body)
  return { GITHUB_EVENT_NAME: 'push', GITHUB_REF: ref, GITHUB_EVENT_PATH: path }
}

function orphanCommit(repo: string): string {
  gitFixture(repo, ['checkout', '--orphan', 'side'])
  const sha = commitAll(repo, 'orphan')
  gitFixture(repo, ['checkout', '-q', 'master'])
  return sha
}

function shallowFeatureClone(origin: string): string {
  const repo = mkdtempSync(join(tmpdir(), 'qvr264-shallow-'))
  keptRepos.push(repo)
  gitFixture(repo, ['init', '-q'])
  gitFixture(repo, ['remote', 'add', 'origin', origin])
  gitFixture(repo, ['fetch', '--no-tags', '--depth=1', 'origin', 'feature'])
  gitFixture(repo, ['checkout', '-q', '--detach', 'FETCH_HEAD'])
  gitFixture(repo, [
    'fetch',
    '--no-tags',
    '--depth=1',
    'origin',
    'master:refs/remotes/origin/master',
  ])
  return repo
}

describe('comparison base (QVR-264)', () => {
  afterEach(() => {
    while (keptRepos.length > 0) {
      const repo = keptRepos.pop()
      if (repo) rmSync(repo, { recursive: true, force: true })
    }
  })

  it('rejects an application route added on a branch that is not on the approved inventory', () => {
    const repo = initFixture()
    const fork = commitRoute(repo, 'old.ts', '/old')
    gitFixture(repo, ['checkout', '-q', '-b', 'feature'])
    commitRoute(repo, 'extra.ts', '/unlisted')
    gitFixture(repo, ['checkout', '-q', 'master'])
    const moved = commitRoute(repo, 'later.ts', '/on-master')
    gitFixture(repo, ['checkout', '-q', 'feature'])
    setOriginMaster(repo, moved)
    const head = gitFixture(repo, ['rev-parse', 'HEAD'])
    const base = resolveComparisonBase(repo, {})
    expect(base).toBe(fork)
    expect(base).not.toBe(head)
    expect(base).not.toBe(moved)
    expect(coupledRouteFiles(repo, base, 'apps/api/src/routes')).toEqual([])
    expect(addedUnapproved(repo, base)).toEqual(['apps/api/src/routes/extra.ts get /unlisted'])
  })

  it('compares a master tip to its first parent and sees the route that commit added', () => {
    const repo = initFixture()
    const parent = commitRoute(repo, 'old.ts', '/old')
    const tip = commitRoute(repo, 'extra.ts', '/unlisted')
    setOriginMaster(repo, tip)
    const base = resolveComparisonBase(repo, {})
    expect(base).toBe(parent)
    expect(base).not.toBe(tip)
    expect(addedUnapproved(repo, base)).toEqual(['apps/api/src/routes/extra.ts get /unlisted'])
  })

  it('compares a local master checkout at the tip to its first parent', () => {
    const repo = initFixture()
    const parent = commitRoute(repo, 'old.ts', '/old')
    commitRoute(repo, 'extra.ts', '/unlisted')
    const base = resolveComparisonBase(repo, {})
    expect(base).toBe(parent)
    expect(addedUnapproved(repo, base)).toEqual(['apps/api/src/routes/extra.ts get /unlisted'])
  })

  it('uses the push before commit when that ancestor is in the checkout', () => {
    const repo = initFixture()
    const root = commitRoute(repo, 'old.ts', '/old')
    commitRoute(repo, 'mid.ts', '/from-mid')
    const tip = commitRoute(repo, 'tip.ts', '/from-tip')
    setOriginMaster(repo, tip)
    const base = resolveComparisonBase(repo, eventEnv(repo, JSON.stringify({ before: root })))
    expect(base).toBe(root)
    expect(addedUnapproved(repo, base)).toEqual([
      'apps/api/src/routes/mid.ts get /from-mid',
      'apps/api/src/routes/tip.ts get /from-tip',
    ])
  })

  it('keeps the first parent when the push before SHA is not a distinct ancestor', () => {
    const repo = initFixture()
    commitRoute(repo, 'old.ts', '/old')
    const parent = commitRoute(repo, 'mid.ts', '/from-mid')
    const tip = commitRoute(repo, 'tip.ts', '/from-tip')
    setOriginMaster(repo, tip)
    const orphan = orphanCommit(repo)
    const older = gitFixture(repo, ['rev-parse', 'HEAD~2'])
    const bodies = [
      'not-json',
      JSON.stringify({}),
      JSON.stringify({ before: 1 }),
      JSON.stringify({ before: 'nope' }),
      JSON.stringify({ before: '0'.repeat(40) }),
      JSON.stringify({ before: 'ab'.repeat(20) }),
      JSON.stringify({ before: tip }),
      JSON.stringify({ before: orphan }),
    ]
    for (const body of bodies) {
      expect(resolveComparisonBase(repo, eventEnv(repo, body))).toBe(parent)
    }
    expect(
      resolveComparisonBase(repo, { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/master' }),
    ).toBe(parent)
    expect(
      resolveComparisonBase(
        repo,
        eventEnv(repo, JSON.stringify({ before: older }), 'refs/heads/other'),
      ),
    ).toBe(parent)
  })

  it('treats a master push as the tip even when origin/master is not HEAD', () => {
    const repo = initFixture()
    const root = commitRoute(repo, 'old.ts', '/old')
    setOriginMaster(repo, root)
    gitFixture(repo, ['checkout', '-q', '-b', 'feature'])
    commitRoute(repo, 'mid.ts', '/from-mid')
    const parent = gitFixture(repo, ['rev-parse', 'HEAD'])
    commitRoute(repo, 'tip.ts', '/from-tip')
    const base = resolveComparisonBase(repo, {
      GITHUB_EVENT_NAME: 'push',
      GITHUB_REF: 'refs/heads/master',
    })
    expect(base).toBe(parent)
    expect(addedUnapproved(repo, base)).toEqual(['apps/api/src/routes/tip.ts get /from-tip'])
  })

  it('uses local master when origin/master is absent', () => {
    const repo = initFixture()
    const main = commitRoute(repo, 'old.ts', '/old')
    gitFixture(repo, ['checkout', '-q', '-b', 'feature'])
    commitRoute(repo, 'extra.ts', '/unlisted')
    expect(resolveComparisonBase(repo, {})).toBe(main)
    expect(addedUnapproved(repo, main)).toEqual(['apps/api/src/routes/extra.ts get /unlisted'])
  })

  it('fails when a master tip has no commit other than HEAD', () => {
    const repo = initFixture()
    const only = commitRoute(repo, 'extra.ts', '/unlisted')
    setOriginMaster(repo, only)
    expect(() => resolveComparisonBase(repo, {})).toThrow(NoDistinctBaseError)
    expect(() => resolveComparisonBase(repo, {})).toThrow(/no first parent/)
    expect(() => resolveComparisonBase(repo, {})).toThrow(/empty diff against HEAD is not a pass/)
  })

  it('fails when a feature checkout has no mainline ref', () => {
    const repo = initFixture()
    commitRoute(repo, 'old.ts', '/old')
    gitFixture(repo, ['checkout', '-q', '--detach'])
    gitFixture(repo, ['update-ref', '-d', 'refs/heads/master'])
    expect(() => resolveComparisonBase(repo, {})).toThrow(NoDistinctBaseError)
    expect(() => resolveComparisonBase(repo, {})).toThrow(/no origin\/master or master ref/)
    expect(() => resolveComparisonBase(repo, {})).toThrow(/empty diff against HEAD is not a pass/)
  })

  it('fails when the merge-base with mainline is HEAD', () => {
    const repo = initFixture()
    const older = commitRoute(repo, 'old.ts', '/old')
    const tip = commitRoute(repo, 'newer.ts', '/newer')
    setOriginMaster(repo, tip)
    gitFixture(repo, ['checkout', '-q', '--detach', older])
    expect(() => resolveComparisonBase(repo, {})).toThrow(NoDistinctBaseError)
    expect(() => resolveComparisonBase(repo, {})).toThrow(/not a different commit/)
    expect(() => resolveComparisonBase(repo, {})).toThrow(/empty diff against HEAD is not a pass/)
  })

  it('fails when the feature checkout is too shallow to find a merge-base', () => {
    const origin = initFixture()
    const fork = commitRoute(origin, 'old.ts', '/old')
    commitRoute(origin, 'master.ts', '/on-master')
    gitFixture(origin, ['checkout', '-q', '-b', 'feature', fork])
    commitRoute(origin, 'extra.ts', '/unlisted')
    const clone = shallowFeatureClone(origin)
    expect(() => resolveComparisonBase(clone, {})).toThrow(NoDistinctBaseError)
    expect(() => resolveComparisonBase(clone, {})).toThrow(/too shallow/)
    expect(() => resolveComparisonBase(clone, {})).toThrow(/empty diff against HEAD is not a pass/)
  })

  it('ignores tests and non-typescript paths, and reads a route that already existed', () => {
    const repo = initFixture()
    const fork = commitRoute(repo, 'old.ts', '/old')
    gitFixture(repo, ['checkout', '-q', '-b', 'feature'])
    writeFileSync(
      join(repo, 'apps/api/src/routes/old.ts'),
      "r.get('/old', handler)\nr.get('/added-on-old', handler)\n",
    )
    const routes = join(repo, 'apps/api/src/routes')
    mkdirSync(join(routes, '__tests__'), { recursive: true })
    writeFileSync(join(routes, '__tests__/helper.ts'), "r.get('/hidden', handler)\n")
    writeFileSync(join(routes, '__tests__/extra.test.ts'), "r.get('/hidden-test', handler)\n")
    writeFileSync(join(routes, 'extra.test.ts'), "r.get('/also-hidden', handler)\n")
    writeFileSync(join(routes, 'notes.md'), "r.get('/markdown', handler)\n")
    commitAll(repo, 'noise')
    setOriginMaster(repo, fork)
    expect(routeRegistrationsAdded(repo, fork, 'apps/api/src/routes')).toEqual([
      'apps/api/src/routes/old.ts get /added-on-old',
    ])
  })

  it('reports a changed route file that imports the sanitizer', () => {
    const repo = initFixture()
    const fork = commitRoute(repo, 'old.ts', '/old')
    gitFixture(repo, ['checkout', '-q', '-b', 'feature'])
    writeFileSync(
      join(repo, 'apps/api/src/routes/coupled.ts'),
      "import { run } from '../../../infra/ops/sanitize/src/cli.js'\nr.get('/internal', run)\n",
    )
    commitAll(repo, 'coupled')
    setOriginMaster(repo, fork)
    expect(coupledRouteFiles(repo, fork, 'apps/api/src/routes')).toEqual([
      'apps/api/src/routes/coupled.ts',
    ])
  })
})
