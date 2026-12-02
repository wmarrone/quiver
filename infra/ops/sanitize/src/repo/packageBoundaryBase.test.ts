import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  NoDistinctBaseError,
  coupledRouteFiles,
  resolveComparisonBase,
  routeRegistrationsAdded,
} from './comparisonBase.js'

const keptRepos: string[] = []
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const masterFetchLine =
  /run: (git fetch --no-tags --depth=\d+ origin master:refs\/remotes\/origin\/master)/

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

function jobBody(file: string, job: string): string {
  const text = readFileSync(join(repoRoot, file), 'utf8')
  const marker = `\n  ${job}:\n`
  const start = text.indexOf(marker)
  if (start < 0) throw new Error(`missing ${job} in ${file}`)
  const from = start + marker.length
  const next = text.slice(from).search(/\n {2}[a-z0-9-]+:\n/)
  return next < 0 ? text.slice(from) : text.slice(from, from + next)
}

function masterFetch(file: string, job: string): string {
  const match = jobBody(file, job).match(masterFetchLine)
  if (!match?.[1]) throw new Error(`missing master fetch in ${file} ${job}`)
  return match[1]
}

function runFetch(repo: string, line: string): void {
  const args = line.split(' ')
  if (args[0] !== 'git') throw new Error(line)
  gitFixture(repo, args.slice(1))
}

function cloneDepth(origin: string, depth: number): string {
  const repo = mkdtempSync(join(tmpdir(), 'qvr264-shallow-'))
  keptRepos.push(repo)
  execFileSync('git', ['clone', '-q', `--depth=${depth}`, origin, repo], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return repo
}

function checkoutMerge(origin: string, merge: string): string {
  const repo = mkdtempSync(join(tmpdir(), 'qvr264-shallow-'))
  keptRepos.push(repo)
  gitFixture(repo, ['init', '-q'])
  gitFixture(repo, ['remote', 'add', 'origin', origin])
  gitFixture(repo, ['fetch', '-q', '--depth=2', 'origin', `${merge}:refs/remotes/pull/1/merge`])
  gitFixture(repo, ['checkout', '-q', '--detach', 'refs/remotes/pull/1/merge'])
  return repo
}

describe('comparison base (QVR-264)', () => {
  afterEach(() => {
    while (keptRepos.length > 0) {
      const repo = keptRepos.pop()
      if (repo) rmSync(repo, { recursive: true, force: true })
    }
  })

  it('sees an application route added on a branch and does not treat it as a sanitizer coupling', () => {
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
    expect(routeRegistrationsAdded(repo, base, 'apps/api/src/routes').sort()).toEqual([
      'apps/api/src/routes/extra.ts get /unlisted',
    ])
  })

  it('compares a master tip to its first parent and sees the route that commit added', () => {
    const repo = initFixture()
    const parent = commitRoute(repo, 'old.ts', '/old')
    const tip = commitRoute(repo, 'extra.ts', '/unlisted')
    setOriginMaster(repo, tip)
    const base = resolveComparisonBase(repo, {})
    expect(base).toBe(parent)
    expect(base).not.toBe(tip)
    expect(routeRegistrationsAdded(repo, base, 'apps/api/src/routes').sort()).toEqual([
      'apps/api/src/routes/extra.ts get /unlisted',
    ])
  })

  it('compares a local master checkout at the tip to its first parent', () => {
    const repo = initFixture()
    const parent = commitRoute(repo, 'old.ts', '/old')
    commitRoute(repo, 'extra.ts', '/unlisted')
    const base = resolveComparisonBase(repo, {})
    expect(base).toBe(parent)
    expect(routeRegistrationsAdded(repo, base, 'apps/api/src/routes').sort()).toEqual([
      'apps/api/src/routes/extra.ts get /unlisted',
    ])
  })

  it('uses the push before commit when that ancestor is in the checkout', () => {
    const repo = initFixture()
    const root = commitRoute(repo, 'old.ts', '/old')
    commitRoute(repo, 'mid.ts', '/from-mid')
    const tip = commitRoute(repo, 'tip.ts', '/from-tip')
    setOriginMaster(repo, tip)
    const base = resolveComparisonBase(repo, eventEnv(repo, JSON.stringify({ before: root })))
    expect(base).toBe(root)
    expect(routeRegistrationsAdded(repo, base, 'apps/api/src/routes').sort()).toEqual([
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
    expect(routeRegistrationsAdded(repo, base, 'apps/api/src/routes').sort()).toEqual([
      'apps/api/src/routes/tip.ts get /from-tip',
    ])
  })

  it('uses local master when origin/master is absent', () => {
    const repo = initFixture()
    const main = commitRoute(repo, 'old.ts', '/old')
    gitFixture(repo, ['checkout', '-q', '-b', 'feature'])
    commitRoute(repo, 'extra.ts', '/unlisted')
    expect(resolveComparisonBase(repo, {})).toBe(main)
    expect(routeRegistrationsAdded(repo, main, 'apps/api/src/routes').sort()).toEqual([
      'apps/api/src/routes/extra.ts get /unlisted',
    ])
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

  it('keeps the first parent when sanitize-image fetches the master tip it checked out', () => {
    const origin = initFixture()
    const parent = commitRoute(origin, 'old.ts', '/old')
    commitRoute(origin, 'tip.ts', '/tip')
    const command = masterFetch('.github/workflows/sanitize-image.yml', 'sanitize-integration')
    expect(command).toBe('git fetch --no-tags --depth=2 origin master:refs/remotes/origin/master')
    expect(jobBody('.github/workflows/sanitize-image.yml', 'gate')).not.toContain('git fetch')

    const kept = cloneDepth(origin, 2)
    runFetch(kept, command)
    expect(gitFixture(kept, ['rev-parse', 'HEAD^1'])).toBe(parent)
    const push = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/master' }
    expect(resolveComparisonBase(kept, {})).toBe(parent)
    expect(resolveComparisonBase(kept, push)).toBe(parent)

    const dropped = cloneDepth(origin, 2)
    runFetch(dropped, 'git fetch --no-tags --depth=1 origin master:refs/remotes/origin/master')
    expect(() => gitFixture(dropped, ['rev-parse', '--verify', 'HEAD^1'])).toThrow()
    expect(() => resolveComparisonBase(dropped, push)).toThrow(NoDistinctBaseError)
    expect(() => resolveComparisonBase(dropped, push)).toThrow(/no first parent/)
  })

  it('keeps the pull-request merge-base when ci-pr fetches master at depth 1', () => {
    const origin = initFixture()
    const base = commitRoute(origin, 'old.ts', '/old')
    gitFixture(origin, ['checkout', '-q', '-b', 'feature'])
    commitRoute(origin, 'extra.ts', '/on-feature')
    gitFixture(origin, ['checkout', '-q', '--detach', base])
    gitFixture(origin, ['merge', '-q', '--no-ff', 'feature', '-m', 'merge'])
    const merge = gitFixture(origin, ['rev-parse', 'HEAD'])
    gitFixture(origin, ['update-ref', 'refs/pull/1/merge', merge])
    gitFixture(origin, ['checkout', '-q', 'master'])

    const command = 'git fetch --no-tags --depth=1 origin master:refs/remotes/origin/master'
    expect(masterFetch('.github/workflows/ci-pr.yml', 'unit-rest')).toBe(command)
    expect(masterFetch('.github/workflows/ci-pr.yml', 'sanitize-integration')).toBe(command)

    const clone = checkoutMerge(origin, merge)
    expect(gitFixture(clone, ['rev-parse', 'HEAD^1'])).toBe(base)
    runFetch(clone, command)
    expect(gitFixture(clone, ['rev-parse', 'HEAD^1'])).toBe(base)
    expect(gitFixture(clone, ['merge-base', 'HEAD', 'origin/master'])).toBe(base)
  })
})
