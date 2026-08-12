import { describe, expect, it } from 'vitest'
import {
  DOCUMENT_CONTENT_TYPES,
  isDocumentContentType,
  isViewableDocumentContentType,
  VIEWABLE_DOCUMENT_CONTENT_TYPES,
} from '../index.js'

describe('document content types', () => {
  it('treats PDF, JPEG, and PNG as browser-viewable', () => {
    expect([...VIEWABLE_DOCUMENT_CONTENT_TYPES]).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
    ])
    expect(isViewableDocumentContentType('application/pdf')).toBe(true)
    expect(isViewableDocumentContentType('image/jpeg')).toBe(true)
    expect(isViewableDocumentContentType('image/png')).toBe(true)
  })

  it('does not treat Word as viewable', () => {
    expect(isViewableDocumentContentType('application/msword')).toBe(false)
    expect(
      isViewableDocumentContentType(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).toBe(false)
  })

  it('viewable types are a subset of allowed upload types', () => {
    for (const ct of VIEWABLE_DOCUMENT_CONTENT_TYPES) {
      expect(isDocumentContentType(ct)).toBe(true)
      expect(DOCUMENT_CONTENT_TYPES).toContain(ct)
    }
  })
})
