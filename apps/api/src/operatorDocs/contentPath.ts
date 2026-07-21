import path from 'node:path'

/**
 * Directory of committed markdown copies shipped with the API image.
 * Resolved relative to this module so it works from both `src/` (tsx) and `dist/`.
 */
export function operatorDocsContentDir(): string {
  // CommonJS `__dirname` (apps/api has no `"type": "module"`).
  // src/operatorDocs → ../../content/operator-docs
  // dist/operatorDocs → ../../content/operator-docs
  return path.resolve(__dirname, '../../content/operator-docs')
}

export function operatorDocFilePath(slug: string): string {
  // Slug is always looked up from the manifest before this is called; still
  // reject path separators so a future mistake cannot escape the content dir.
  if (slug.includes('/') || slug.includes('\\') || slug.includes('..')) {
    throw new Error(`Invalid operator doc slug: ${slug}`)
  }
  return path.join(operatorDocsContentDir(), `${slug}.md`)
}
