/**
 * Generate IWMS import-row JSON Schemas from Zod and sync downloadable assets
 * into `apps/api/content/iwms-import/` (shipped with the API image).
 *
 * Usage (repo root):
 *   pnpm import-schemas:sync
 *
 * Or from apps/api:
 *   pnpm exec tsx scripts/generateImportSchemas.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  formatImportSchemaJson,
  generateImportSchemaDocuments,
} from '../src/importSchemas/generateImportSchemaDocuments.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const apiRoot = path.resolve(__dirname, '..')
const repoRoot = path.resolve(apiRoot, '../..')
const docsDir = path.join(repoRoot, 'docs/skills/iwms-bulk-import')
const skillSrcDir = path.join(repoRoot, '.claude/skills/quiver-import-prep')
const contentDir = path.join(apiRoot, 'content/iwms-import')
const contentSkillDir = path.join(contentDir, 'skill')

function writeText(filePath: string, contents: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, contents, 'utf8')
}

function copyFile(src: string, dest: string): void {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(src, dest)
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name.endsWith('.skill')) continue
    const from = path.join(src, entry.name)
    const to = path.join(dest, entry.name)
    if (entry.isDirectory()) {
      copyDirRecursive(from, to)
    } else if (entry.isFile()) {
      copyFile(from, to)
    }
  }
}

function main(): void {
  if (!fs.existsSync(docsDir)) {
    throw new Error(`Missing docs dir: ${docsDir}`)
  }
  if (!fs.existsSync(skillSrcDir)) {
    throw new Error(`Missing skill dir: ${skillSrcDir}`)
  }

  const docs = generateImportSchemaDocuments()
  const locationsPath = path.join(docsDir, 'locations.import.schema.json')
  const equipmentPath = path.join(docsDir, 'equipment.import.schema.json')
  writeText(locationsPath, formatImportSchemaJson(docs.locations))
  writeText(equipmentPath, formatImportSchemaJson(docs.equipment))
  console.log(`wrote ${path.relative(repoRoot, locationsPath)}`)
  console.log(`wrote ${path.relative(repoRoot, equipmentPath)}`)

  // Keep Cowork skill reference templates aligned with docs/skills.
  for (const name of ['locations.template.tsv', 'equipment.template.tsv'] as const) {
    copyFile(path.join(docsDir, name), path.join(skillSrcDir, 'reference', name))
    console.log(`synced .claude/skills/quiver-import-prep/reference/${name}`)
  }

  fs.mkdirSync(contentDir, { recursive: true })
  for (const name of [
    'locations.template.tsv',
    'equipment.template.tsv',
    'locations.import.schema.json',
    'equipment.import.schema.json',
  ] as const) {
    copyFile(path.join(docsDir, name), path.join(contentDir, name))
    console.log(`synced content/iwms-import/${name}`)
  }

  // Fresh skill tree for on-the-fly zip (Docker has no .claude/ at runtime).
  fs.rmSync(contentSkillDir, { recursive: true, force: true })
  copyDirRecursive(skillSrcDir, contentSkillDir)
  console.log(`synced content/iwms-import/skill/ from .claude/skills/quiver-import-prep/`)
  console.log('done')
}

main()
