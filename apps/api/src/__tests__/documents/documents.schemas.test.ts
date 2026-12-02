import { describe, expect, it } from 'vitest'
import { createDocumentRequestSchema, DOCUMENT_MAX_BYTES } from '@quiver/types'

const ONE_HUNDRED_MIB = 100 * 1024 * 1024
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

  it('QVR-180-API-01 accepts 100 MiB and rejects one byte over', () => {
    expect(DOCUMENT_MAX_BYTES).toBe(ONE_HUNDRED_MIB)
    const accepted = parseBody(
      {
        hostType: 'location',
        hostSlug: 'abcdefghijklmnopqr1234',
        documentType: 'contract',
        title: 'Policy',
        fileName: 'policy.pdf',
        contentType: 'application/pdf',
        byteSize: ONE_HUNDRED_MIB,
      },
      createDocumentRequestSchema,
    )
    expect(accepted.ok).toBe(true)
    const rejected = parseBody(
      {
        hostType: 'location',
        hostSlug: 'abcdefghijklmnopqr1234',
        documentType: 'contract',
        title: 'Policy',
        fileName: 'policy.pdf',
        contentType: 'application/pdf',
        byteSize: ONE_HUNDRED_MIB + 1,
      },
      createDocumentRequestSchema,
    )
    expect(rejected.ok).toBe(false)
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
