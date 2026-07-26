import { describe, expect, it } from 'vitest'
import { createDocumentRequestSchema, DOCUMENT_MAX_BYTES } from '@quiver/types'
import { parseBody } from '../../util/zodBody'

describe('document request schemas via parseBody', () => {
  it('accepts a valid create body', () => {
    const parsed = parseBody(
      {
        hostType: 'location',
        hostSlug: 'abcdefghijklmnopqr1234',
        documentType: 'contract',
        title: 'Lease',
        fileName: 'lease.pdf',
        contentType: 'application/pdf',
        byteSize: 1024,
      },
      createDocumentRequestSchema,
    )
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.title).toBe('Lease')
      expect(parsed.value.notes).toBeNull()
    }
  })

  it('rejects disallowed content types', () => {
    const parsed = parseBody(
      {
        hostType: 'org',
        hostSlug: 'abcdefghijklmnopqr1234',
        documentType: 'other',
        title: 'X',
        fileName: 'x.exe',
        contentType: 'application/octet-stream',
        byteSize: 10,
      },
      createDocumentRequestSchema,
    )
    expect(parsed.ok).toBe(false)
  })

  it('rejects oversized byteSize', () => {
    const parsed = parseBody(
      {
        hostType: 'equipment',
        hostSlug: 'abcdefghijklmnopqr1234',
        documentType: 'manual',
        title: 'Manual',
        fileName: 'manual.pdf',
        contentType: 'application/pdf',
        byteSize: DOCUMENT_MAX_BYTES + 1,
      },
      createDocumentRequestSchema,
    )
    expect(parsed.ok).toBe(false)
  })

  it('rejects path separators in fileName', () => {
    const parsed = parseBody(
      {
        hostType: 'location',
        hostSlug: 'abcdefghijklmnopqr1234',
        documentType: 'other',
        title: 'X',
        fileName: 'a/b.pdf',
        contentType: 'application/pdf',
        byteSize: 10,
      },
      createDocumentRequestSchema,
    )
    expect(parsed.ok).toBe(false)
  })
})
