import { readdir } from 'node:fs/promises'
import path from 'node:path'

/** Directories the valuation measurements never enter. */
export const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.turbo',
  '.next',
  '_sandbox',
  '_localdata',
  'coverage',
  '.git',
  '.terraform',
])

export function shouldExclude(relativePath: string): boolean {
  return relativePath.split('/').some((part) => EXCLUDED_DIRS.has(part))
}

export async function walkFiles(
  repoRoot: string,
  accept: (relativePath: string) => boolean,
): Promise<string[]> {
  const found: string[] = []

  async function recurse(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      if (EXCLUDED_DIRS.has(entry.name)) continue
      const absolute = path.join(directory, entry.name)
      const relative = path.relative(repoRoot, absolute).split(path.sep).join('/')
      if (entry.isDirectory()) {
        await recurse(absolute)
        continue
      }
      if (entry.isFile() && accept(relative)) found.push(relative)
    }
  }

  await recurse(repoRoot)
  found.sort()
  return found
}
