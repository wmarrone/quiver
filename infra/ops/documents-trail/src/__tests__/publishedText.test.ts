import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const forbidden = /arn:|https?:\/\/|quiver-|\b\d{12}\b|X-Amz/

function fetchEvidence(markdown: string): string {
  const start = markdown.indexOf('## Fetch evidence')
  const next = markdown.indexOf('\n## ', start + 1)
  return markdown.slice(start, next === -1 ? undefined : next)
}

function assertPublished(storage: string, procedure: string): void {
  const section = fetchEvidence(storage)
  expect(section.startsWith('## Fetch evidence')).toBe(true)
  expect(section).toContain('every 5 minutes')
  expect(section).toContain('20 minutes')
  expect(section).toContain('query string')
  expect(section).toContain('signing time')
  expect(section).toContain('Mint one agent link')
  expect(section).toContain('HeadObject must be absent')
  expect(section).toContain('Q5')
  expect(section).toContain('hand-copied field list')
  expect(section).not.toMatch(forbidden)
  expect(section).toContain('The selector is not on')
  expect(section).not.toContain('evidence is live')
  expect(procedure).toContain('does not say fetch evidence is live')
  expect(procedure).toContain('does not cover a production apply')
  expect(procedure).toContain('This procedure is test-only')
  expect(procedure).toContain('Q1, Q2, and Q4')
  expect(procedure).toContain('1,000')
  expect(procedure).toContain('QVR-78')
  expect(procedure).toContain('merge --baseline')
  expect(procedure).toContain('baseline-selector-missing')
  expect(procedure).not.toMatch(forbidden)
  expect(procedure).not.toContain('infra/')
}

describe('published fetch-evidence text', () => {
  it('keeps identifiers out of the new storage section and the procedure page', () => {
    const storage = readFileSync(join(repoRoot, 'docs/operational-documents-storage.md'), 'utf8')
    const procedure = readFileSync(
      join(repoRoot, 'docs/documents-fetch-evidence-operations.md'),
      'utf8',
    )
    assertPublished(storage, procedure)
  })

  it('checks the synced operator copies the same way', () => {
    const storage = readFileSync(
      join(repoRoot, 'apps/api/content/operator-docs/operational-documents-storage.md'),
      'utf8',
    )
    const procedure = readFileSync(
      join(repoRoot, 'apps/api/content/operator-docs/documents-fetch-evidence-operations.md'),
      'utf8',
    )
    const sourceStorage = readFileSync(
      join(repoRoot, 'docs/operational-documents-storage.md'),
      'utf8',
    )
    const sourceProcedure = readFileSync(
      join(repoRoot, 'docs/documents-fetch-evidence-operations.md'),
      'utf8',
    )
    expect(storage).toBe(sourceStorage)
    expect(procedure).toBe(sourceProcedure)
    assertPublished(storage, procedure)
  })
})
