import { afterEach, describe, expect, it } from 'vitest'
import { getDocumentsDownloadTtlSeconds, getDocumentsUrlTtlSeconds } from '../env'

describe('document URL TTL', () => {
  const previous = process.env.DOCUMENTS_URL_TTL_SECONDS

  afterEach(() => {
    if (previous === undefined) delete process.env.DOCUMENTS_URL_TTL_SECONDS
    else process.env.DOCUMENTS_URL_TTL_SECONDS = previous
  })

  it('QVR-167-AC18 refuses a TTL over 900 and caps download links at 300', () => {
    process.env.DOCUMENTS_URL_TTL_SECONDS = '901'
    expect(() => getDocumentsUrlTtlSeconds()).toThrow(/900 or less/)
    process.env.DOCUMENTS_URL_TTL_SECONDS = '600'
    expect(getDocumentsUrlTtlSeconds()).toBe(600)
    expect(getDocumentsDownloadTtlSeconds()).toBe(300)
    delete process.env.DOCUMENTS_URL_TTL_SECONDS
    expect(getDocumentsUrlTtlSeconds()).toBe(300)
  })
})
