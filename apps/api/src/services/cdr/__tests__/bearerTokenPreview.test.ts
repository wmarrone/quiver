import { describe, expect, it } from 'vitest'
import { previewBearerToken, BEARER_TOKEN_PREVIEW_ELLIPSIS } from '../bearerTokenPreview'

describe('previewBearerToken', () => {
  it('returns first4 ellipsis last4', () => {
    expect(previewBearerToken('abcdefghijklmnop')).toBe(`abcd${BEARER_TOKEN_PREVIEW_ELLIPSIS}mnop`)
  })

  it('rejects tokens shorter than 16 chars', () => {
    expect(() => previewBearerToken('short')).toThrow(/at least 16/)
  })
})
