/**
 * Map markdown hrefs that point at sibling docs (e.g. `./foo.md#bar` or `foo.md`)
 * onto in-app `/admin/docs/<slug>` routes. Returns null when the href is not a
 * known doc link so MarkdownView leaves it alone.
 */
export function mapDocLinkToRoute(href: string, knownSlugs: ReadonlySet<string>): string | null {
  const hashIndex = href.indexOf('#')
  const pathPart = hashIndex >= 0 ? href.slice(0, hashIndex) : href
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : ''

  if (pathPart.length === 0) {
    // Pure fragment — leave for in-page anchor navigation
    return null
  }

  if (/^https?:\/\//i.test(pathPart) || pathPart.startsWith('mailto:')) {
    return null
  }

  const base = pathPart.split(/[?#]/)[0] ?? pathPart
  const fileName = base.split('/').pop() ?? base
  if (!fileName.endsWith('.md')) {
    return null
  }

  const slug = fileName.slice(0, -3)
  if (!knownSlugs.has(slug)) {
    return null
  }

  return `/admin/docs/${slug}${hash}`
}
