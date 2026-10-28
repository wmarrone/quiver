import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const codeowners = readFileSync(join(__dirname, '../../../../.github/CODEOWNERS'), 'utf8')

function matches(pattern: string, path: string): boolean {
  if (pattern === '*') return true
  const anchored = pattern.startsWith('/') ? pattern.slice(1) : pattern
  const prefix = anchored.endsWith('/') ? anchored : `${anchored}/`
  return path === anchored || path.startsWith(prefix)
}

/** Last matching line wins, the same rule GitHub uses. */
export function codeownersFor(path: string): { pattern: string; owners: string[] } | null {
  let winner: { pattern: string; owners: string[] } | null = null
  for (const line of codeowners.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue
    const [pattern, ...owners] = trimmed.split(/\s+/)
    if (pattern == null || owners.length === 0) continue
    if (matches(pattern, path)) winner = { pattern, owners }
  }
  return winner
}

describe('CODEOWNERS for the definitions package', () => {
  it('uses only directory or file prefixes, which is all this matcher supports', () => {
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
})
