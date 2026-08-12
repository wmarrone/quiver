import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  formatImportSchemaJson,
  generateImportSchemaDocuments,
} from '../importSchemas/generateImportSchemaDocuments'

// __tests__ → src → api → apps → repo root
const repoDocsDir = path.resolve(__dirname, '../../../../docs/skills/iwms-bulk-import')
const contentDir = path.resolve(__dirname, '../../content/iwms-import')

describe('IWMS import JSON Schema drift', () => {
  it('keeps committed schemas in sync with Zod (run pnpm import-schemas:sync)', () => {
    if (!fs.existsSync(repoDocsDir)) {
      // Skip when the docs tree is not present (unusual CI prune) rather than false-fail.
      return
    }

    const generated = generateImportSchemaDocuments()

    for (const [label, doc] of [
      ['locations', generated.locations],
      ['equipment', generated.equipment],
    ] as const) {
      const filePath = path.join(repoDocsDir, `${label}.import.schema.json`)
      expect(
        fs.existsSync(filePath),
        `missing ${label} schema — run pnpm import-schemas:sync`,
      ).toBe(true)
      const onDisk = fs.readFileSync(filePath, 'utf8')
      let parsed: unknown
      try {
        parsed = JSON.parse(onDisk)
      } catch {
        expect.fail(`${label}.import.schema.json is not valid JSON — run pnpm import-schemas:sync`)
      }
      // Compare parsed documents, not pretty-print: lint-staged Prettier collapses
      // short arrays, which is not a Zod contract change.
      expect(
        parsed,
        `${label}.import.schema.json is out of sync — run pnpm import-schemas:sync`,
      ).toEqual(JSON.parse(formatImportSchemaJson(doc)))
    }
  })

  it('keeps API content templates synced for download endpoints', () => {
    if (!fs.existsSync(repoDocsDir)) return
    if (!fs.existsSync(contentDir)) {
      expect.fail('content/iwms-import missing — run pnpm import-schemas:sync')
    }
    for (const name of ['locations.template.tsv', 'equipment.template.tsv'] as const) {
      const source = fs.readFileSync(path.join(repoDocsDir, name))
      const content = fs.readFileSync(path.join(contentDir, name))
      expect(content.equals(source), `${name} content copy out of sync`).toBe(true)
    }
    expect(fs.existsSync(path.join(contentDir, 'skill/SKILL.md'))).toBe(true)
  })
})
