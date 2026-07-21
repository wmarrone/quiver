import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { OPERATOR_DOCS_MANIFEST } from '../manifest'
import { operatorDocFilePath, operatorDocsContentDir } from '../contentPath'

// __tests__ → operatorDocs → src → api → apps → repo root
const repoDocsRoot = path.resolve(__dirname, '../../../../../docs')

describe('operator docs manifest', () => {
  it('has unique slugs and root-level source files only', () => {
    const slugs = OPERATOR_DOCS_MANIFEST.map((e) => e.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const entry of OPERATOR_DOCS_MANIFEST) {
      expect(entry.sourceFile).not.toMatch(/[/\\]/)
      expect(entry.sourceFile.endsWith('.md')).toBe(true)
      expect(entry.slug).not.toMatch(/[/\\.]/)
    }
  })

  it('keeps committed content in sync with repo docs (run pnpm docs:sync)', () => {
    const contentDir = operatorDocsContentDir()
    expect(fs.existsSync(contentDir)).toBe(true)

    for (const entry of OPERATOR_DOCS_MANIFEST) {
      const sourcePath = path.join(repoDocsRoot, entry.sourceFile)
      const contentPath = operatorDocFilePath(entry.slug)
      expect(fs.existsSync(sourcePath), `missing source ${entry.sourceFile}`).toBe(true)
      expect(
        fs.existsSync(contentPath),
        `missing synced ${entry.slug}.md — run pnpm docs:sync`,
      ).toBe(true)
      const source = fs.readFileSync(sourcePath)
      const content = fs.readFileSync(contentPath)
      expect(content.equals(source), `${entry.slug}.md is out of sync — run pnpm docs:sync`).toBe(
        true,
      )
    }

    const onDisk = fs
      .readdirSync(contentDir)
      .filter((n) => n.endsWith('.md') && n !== 'README.md')
      .map((n) => n.slice(0, -3))
    const expected = new Set(OPERATOR_DOCS_MANIFEST.map((e) => e.slug))
    for (const slug of onDisk) {
      expect(expected.has(slug), `stale content file ${slug}.md — run pnpm docs:sync`).toBe(true)
    }
  })
})
