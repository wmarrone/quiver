/**
 * Copy allowlisted docs from repo `docs/` into `apps/api/content/operator-docs/`.
 *
 * Usage (from apps/api or repo root via filter):
 *   pnpm docs:sync
 *
 * Run after editing a source doc that is listed in the operator docs manifest.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { OPERATOR_DOCS_MANIFEST } from '../src/operatorDocs/manifest.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const apiRoot = path.resolve(__dirname, '..')
const repoRoot = path.resolve(apiRoot, '../..')
const docsRoot = path.join(repoRoot, 'docs')
const outDir = path.join(apiRoot, 'content/operator-docs')

fs.mkdirSync(outDir, { recursive: true })

const expectedSlugs = new Set(OPERATOR_DOCS_MANIFEST.map((e) => e.slug))
let copied = 0

for (const entry of OPERATOR_DOCS_MANIFEST) {
  if (entry.sourceFile.includes('/') || entry.sourceFile.includes('..')) {
    throw new Error(`Manifest sourceFile must be a root-level docs file: ${entry.sourceFile}`)
  }
  const src = path.join(docsRoot, entry.sourceFile)
  if (!fs.existsSync(src)) {
    throw new Error(`Source doc missing: ${src}`)
  }
  const dest = path.join(outDir, `${entry.slug}.md`)
  fs.copyFileSync(src, dest)
  console.log(`synced ${entry.sourceFile} → content/operator-docs/${entry.slug}.md`)
  copied += 1
}

// Remove stale copies that are no longer in the manifest
for (const name of fs.readdirSync(outDir)) {
  if (!name.endsWith('.md') || name === 'README.md') continue
  const slug = name.slice(0, -3)
  if (!expectedSlugs.has(slug)) {
    fs.unlinkSync(path.join(outDir, name))
    console.log(`removed stale content/operator-docs/${name}`)
  }
}

console.log(`done: ${copied} doc(s) synced`)
