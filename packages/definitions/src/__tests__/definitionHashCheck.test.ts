import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog.js'
import {
  FLAGGED_SCOPE_TESTS,
  definitionHashErrors,
  type DefinitionHashBaseline,
  type FlaggedHash,
} from '../definitionHashCheck.js'
import {
  computationFingerprint,
  computationFingerprintFrom,
  flaggedEntryHash,
} from '../definitionFingerprint.js'
import type { DefinitionEntry } from '../schema.js'
import { DEFINITION_VERSION } from '../version.js'

const packageRoot = join(__dirname, '../..')
const repoRoot = join(packageRoot, '../..')

function currentFlagged(): Record<string, { entryHash: string; scopeTestHash: string }> {
  const flagged: Record<string, { entryHash: string; scopeTestHash: string }> = {}
  for (const [id, scopeTest] of Object.entries(FLAGGED_SCOPE_TESTS)) {
    flagged[id] = {
      entryHash: flaggedEntryHash(id),
      scopeTestHash: createHash('sha256')
        .update(readFileSync(join(repoRoot, scopeTest)))
        .digest('hex'),
    }
  }
  return flagged
}

function loadBaseline(): DefinitionHashBaseline {
  return JSON.parse(
    readFileSync(join(packageRoot, 'baselines/definition-hashes.json'), 'utf8'),
  ) as DefinitionHashBaseline
}

describe('definition hashes', () => {
  it('matches the committed baseline at the current version', () => {
    const baseline = loadBaseline()
    expect(
      definitionHashErrors({
        version: DEFINITION_VERSION,
        baseline,
        fingerprint: computationFingerprint(),
        flagged: currentFlagged(),
      }),
    ).toEqual([])
  })

  it('fails a computation change that keeps the version and skips regeneration', () => {
    const errors = definitionHashErrors({
      version: 1,
      baseline: { definitionVersion: 1, fingerprint: 'aaa', flagged: {} },
      fingerprint: 'bbb',
      flagged: {},
    })
    expect(errors.join('\n')).toContain('DEFINITION_VERSION was not bumped')
  })

  it('fails a version bump that does not change the computation', () => {
    const errors = definitionHashErrors({
      version: 2,
      baseline: { definitionVersion: 1, fingerprint: 'aaa', flagged: {} },
      fingerprint: 'aaa',
      flagged: {},
    })
    expect(errors.join('\n')).toContain('without a computation hash change')
  })

  it('fails a flagged computation change whose scope test did not change', () => {
    const id = 'rule.countable-invoice'
    const errors = definitionHashErrors({
      version: 2,
      baseline: {
        definitionVersion: 1,
        fingerprint: 'aaa',
        flagged: {
          [id]: { entryHash: 'old', scopeTest: FLAGGED_SCOPE_TESTS[id], scopeTestHash: 'test' },
        },
      },
      fingerprint: 'bbb',
      flagged: { [id]: { entryHash: 'new', scopeTestHash: 'test' } },
    })
    expect(errors.join('\n')).toContain(`${id} flagged computation changed without its scope test`)
  })

  it('accepts a flagged computation change when the scope test changed and the version moved', () => {
    const id = 'rule.countable-invoice'
    const flaggedBaseline: Record<string, FlaggedHash> = {}
    for (const [flaggedId, scopeTest] of Object.entries(FLAGGED_SCOPE_TESTS)) {
      flaggedBaseline[flaggedId] = { entryHash: 'old', scopeTest, scopeTestHash: 'test' }
    }
    const baseline: DefinitionHashBaseline = {
      definitionVersion: 1,
      fingerprint: 'aaa',
      flagged: flaggedBaseline,
    }
    const flagged = currentFlagged()
    for (const flaggedId of Object.keys(FLAGGED_SCOPE_TESTS)) {
      flagged[flaggedId] = {
        entryHash: flaggedId === id ? 'new' : 'old',
        scopeTestHash: flaggedId === id ? 'test-updated' : 'test',
      }
    }
    expect(
      definitionHashErrors({
        version: 2,
        baseline,
        fingerprint: 'bbb',
        flagged,
      }),
    ).toEqual([])
  })

  it('fails when a flagged id is dropped from the baseline', () => {
    const errors = definitionHashErrors({
      version: 1,
      baseline: { definitionVersion: 1, fingerprint: 'aaa', flagged: {} },
      fingerprint: 'aaa',
      flagged: currentFlagged(),
    })
    expect(errors.join('\n')).toContain('missing from the flagged baseline')
  })
})

describe('computation fingerprint', () => {
  it('ignores label, wording, review status, and other non-computation fields', () => {
    const rewritten = DEFINITIONS.map((entry) => ({
      ...entry,
      label: `${entry.label} renamed`,
      plainLanguage: 'Different words for the same rule.',
      reviewStatus: 'provisional-pending-sme' as const,
      effectiveDate: '2099-01-01',
      fields: ['ignored'],
      dependents: ['ignored'],
      sources: [
        {
          origin: 'quiver-config' as const,
          channel: 'quiver-native' as const,
          area: 'Ignored',
          label: 'Ignored',
        },
      ],
      version: 99,
    }))
    expect(computationFingerprintFrom(rewritten)).toBe(computationFingerprint())
    expect(DEFINITION_VERSION).toBe(4)
  })

  it('changes when a computation field changes', () => {
    const rewritten = DEFINITIONS.map((entry) =>
      entry.id === 'vcp.close-rate' ? { ...entry, kind: 'rule' as const } : entry,
    ) as DefinitionEntry[]
    expect(computationFingerprintFrom(rewritten)).not.toBe(computationFingerprint())
  })
})
