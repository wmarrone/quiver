import { describe, expect, it } from 'vitest'
import { extractSunoNextLink, resolveSunoPaginationUrl } from '../sunoPagination'

describe('resolveSunoPaginationUrl', () => {
  it('rewrites http Suno host to configured https base', () => {
    const next = 'http://prod.suno.tech/v1/staff/?limit=5&offset=10'
    expect(resolveSunoPaginationUrl('https://prod.suno.tech', next)).toBe(
      'https://prod.suno.tech/v1/staff/?limit=5&offset=10',
    )
  })

  it('resolves relative next paths against the API base', () => {
    expect(resolveSunoPaginationUrl('https://prod.suno.tech', '/v1/staff/?limit=5&offset=10')).toBe(
      'https://prod.suno.tech/v1/staff/?limit=5&offset=10',
    )
  })
})

describe('extractSunoNextLink', () => {
  it('reads top-level next', () => {
    expect(
      extractSunoNextLink({
        count: 19,
        next: 'http://prod.suno.tech/v1/staff/?limit=5&offset=10',
        results: [],
      }),
    ).toBe('http://prod.suno.tech/v1/staff/?limit=5&offset=10')
  })
})
