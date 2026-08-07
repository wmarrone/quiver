import fs from 'node:fs'
import path from 'node:path'

/**
 * Downloadable IWMS import assets shipped with the API image.
 * Populated by `pnpm import-schemas:sync` (scripts/generateImportSchemas.ts).
 *
 * Resolved relative to this module so it works from both `src/` (tsx) and `dist/`.
 */
export function iwmsImportContentDir(): string {
  // src/services/operational → ../../../content/iwms-import
  // dist/services/operational → ../../../content/iwms-import
  return path.resolve(__dirname, '../../../content/iwms-import')
}

export function iwmsImportTemplatePath(entity: 'locations' | 'equipment'): string {
  return path.join(iwmsImportContentDir(), `${entity}.template.tsv`)
}

export function iwmsImportSkillDir(): string {
  return path.join(iwmsImportContentDir(), 'skill')
}

export function assertIwmsImportContentPresent(): void {
  const dir = iwmsImportContentDir()
  if (!fs.existsSync(dir)) {
    throw new Error(`IWMS import content missing at ${dir} — run pnpm import-schemas:sync`)
  }
}
