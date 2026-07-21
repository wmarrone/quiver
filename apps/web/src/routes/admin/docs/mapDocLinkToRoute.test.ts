import { describe, expect, it } from 'vitest'
import { mapDocLinkToRoute } from './mapDocLinkToRoute'

const slugs = new Set(['features-roles-and-shells', 'identity-and-auth-operations'])

describe('mapDocLinkToRoute', () => {
  it('maps sibling .md links to admin docs routes', () => {
    expect(mapDocLinkToRoute('identity-and-auth-operations.md', slugs)).toBe(
      '/admin/docs/identity-and-auth-operations',
    )
    expect(mapDocLinkToRoute('./features-roles-and-shells.md#section', slugs)).toBe(
      '/admin/docs/features-roles-and-shells#section',
    )
  })

  it('leaves external and unknown links alone', () => {
    expect(mapDocLinkToRoute('https://example.com/a.md', slugs)).toBeNull()
    expect(mapDocLinkToRoute('unknown-doc.md', slugs)).toBeNull()
    expect(mapDocLinkToRoute('#local-anchor', slugs)).toBeNull()
  })
})
