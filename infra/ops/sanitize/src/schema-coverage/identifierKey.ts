/** Same predicate `assertSafeJsonIds` uses for a key that can name a row. */
const IDENTIFIER_KEY = /^(?:id|slug|scopeKey)$|(?:Ids|Slugs|_ids|_slugs|Id|Slug|_id|_slug)$/

export function identifierKey(name: string): boolean {
  return IDENTIFIER_KEY.test(name)
}
