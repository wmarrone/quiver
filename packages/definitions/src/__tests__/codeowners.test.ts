import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const scripts = join(__dirname, '../../../../.github/scripts')
const codeowners = readFileSync(join(__dirname, '../../../../.github/CODEOWNERS'), 'utf8')

function rows(file: string): string[][] {
  return readFileSync(join(scripts, file), 'utf8')
    .split('\n')
    .filter((line) => line.trim().length > 0 && !line.startsWith('#'))
    .map((line) => line.split('\t'))
}

function segmentMatches(pattern: string, segment: string): boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*')
  return new RegExp(`^${source}$`).test(segment)
}

/**
 * A port of path_matches in .github/scripts/path-match.lib.sh, the matcher the ingest
 * guard uses for its allowlist. The shared case table keeps the two in step.
 */
export function pathMatches(pattern: string, path: string): boolean {
  let body = pattern.startsWith('/') ? pattern.slice(1) : pattern
  const folder = body.endsWith('/')
  if (folder) body = body.slice(0, -1)
  const pats = body.split('/')
  const segs = path.split('/')
  const from = (pi: number, fi: number): boolean => {
    if (pi >= pats.length) return folder ? fi < segs.length : fi === segs.length
    const pat = pats[pi]!
    if (pat === '**') {
      if (from(pi + 1, fi)) return true
      for (let k = fi; k < segs.length; k++) {
        if (from(pi + 1, k + 1)) return true
      }
      return false
    }
    if (fi >= segs.length) return false
    return segmentMatches(pat, segs[fi]!) && from(pi + 1, fi + 1)
  }
  return from(0, 0)
}

/** The bare `*` line is the CODEOWNERS catch-all. Every other line is a path pattern. */
export function codeownersMatches(pattern: string, path: string): boolean {
  return pattern === '*' ? true : pathMatches(pattern, path)
}

/**
 * Last matching line wins, the same rule GitHub uses. A line with no owner clears the
 * owner, which is how a folder is exempted from the catch-all.
 */
export function codeownersFor(path: string): { pattern: string; owners: string[] } | null {
  let winner: { pattern: string; owners: string[] } | null = null
  for (const line of codeowners.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue
    const [pattern, ...owners] = trimmed.split(/\s+/)
    if (pattern == null) continue
    if (codeownersMatches(pattern, path)) winner = { pattern, owners }
  }
  return winner
}

describe('CODEOWNERS matcher', () => {
  it('agrees with the shell matcher the ingest guard uses on every shared glob case', () => {
    const cases = rows('path-match-cases.tsv')
    expect(cases.length).toBeGreaterThan(10)
    const script = [
      `. "${join(scripts, 'path-match.lib.sh')}"`,
      "while IFS=$'\\t' read -r pattern file expect; do",
      '  case "$pattern" in "" | \\#*) continue ;; esac',
      '  if path_matches "$pattern" "$file"; then echo match; else echo nomatch; fi',
      `done < "${join(scripts, 'path-match-cases.tsv')}"`,
    ].join('\n')
    const shell = spawnSync('bash', ['-c', script], { encoding: 'utf8' })
    expect(shell.status).toBe(0)
    const shellResults = shell.stdout.trim().split('\n')
    expect(shellResults).toHaveLength(cases.length)

    const mismatches: string[] = []
    cases.forEach(([pattern, path, expected], index) => {
      const ts = pathMatches(pattern!, path!) ? 'match' : 'nomatch'
      if (ts !== expected) mismatches.push(`ts ${pattern} ${path}: want ${expected} got ${ts}`)
      if (shellResults[index] !== expected) {
        mismatches.push(`shell ${pattern} ${path}: want ${expected} got ${shellResults[index]}`)
      }
    })
    expect(mismatches).toEqual([])
  })

  it('gives every path in the shared owner table the owner the table names', () => {
    const cases = rows('codeowners-cases.tsv')
    expect(cases.length).toBeGreaterThan(10)
    const mismatches: string[] = []
    for (const [path, want] of cases) {
      const got = codeownersFor(path!)?.owners.join(' ') ?? ''
      const expected = want === '-' ? '' : want
      if (got !== expected) mismatches.push(`${path}: want [${expected}] got [${got}]`)
    }
    expect(mismatches).toEqual([])
  })
})

describe('CODEOWNERS for the definitions package', () => {
  it('uses only folder or file paths, plus the bare * catch-all', () => {
    const patterns = codeowners
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .map((line) => line.split(/\s+/)[0]!)
      .filter((pattern) => pattern !== '*')
    expect(patterns.filter((pattern) => /[*?[\]!]/.test(pattern))).toEqual([])
  })

  it('last match for version.ts is exactly the definitions owner', () => {
    expect(codeownersFor('packages/definitions/src/version.ts')).toEqual({
      pattern: '/packages/definitions/',
      owners: ['@mark-arrowaud'],
    })
  })

  it('has no-owner lines for exactly the folders in codeowners-unowned.txt', () => {
    const have = codeowners
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .filter((line) => line.split(/\s+/).length === 1)
      .sort()
    const want = readFileSync(join(scripts, 'codeowners-unowned.txt'), 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0 && !line.startsWith('#'))
      .sort()
    expect(want).toHaveLength(6)
    expect(have).toEqual(want)
  })

  it('keeps the catch-all and leaves the tooling folders without an owner', () => {
    expect(codeownersFor('apps/api/src/app.ts')?.owners).toEqual(['@mark-arrowaud'])
    for (const folder of ['.github', '.cursor', '.vscode', '.claude', 'planning', 'tasks']) {
      expect(codeownersFor(`${folder}/x.md`)?.owners).toEqual([])
    }
  })
})
