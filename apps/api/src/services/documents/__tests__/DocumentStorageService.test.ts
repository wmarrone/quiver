import { describe, expect, it } from 'vitest'
import { buildStorageKey, sanitizeFileName } from '../DocumentStorageService'

describe('sanitizeFileName', () => {
  it('keeps safe characters and collapses others', () => {
    expect(sanitizeFileName('Lease Agreement (2024).pdf')).toBe('Lease_Agreement_2024_.pdf')
    expect(sanitizeFileName('../../etc/passwd')).toBe('.._.._etc_passwd')
    expect(sanitizeFileName('')).toBe('file')
  })
})

describe('buildStorageKey', () => {
  it('builds org/type/host/document layout', () => {
    expect(
      buildStorageKey({
        orgSlug: 'acmepractice01',
        documentType: 'contract',
        hostType: 'vendor_contract',
        hostSlug: 'vcslug1234567890abcd',
        documentSlug: 'docslug1234567890abcd12',
        fileName: 'signed-lease.pdf',
      }),
    ).toBe(
      'org/acmepractice01/contract/vendor_contract/vcslug1234567890abcd/docslug1234567890abcd12__signed-lease.pdf',
    )
  })

  it('sanitizes file name in the key', () => {
    const key = buildStorageKey({
      orgSlug: 'org1',
      documentType: 'photo',
      hostType: 'location',
      hostSlug: 'loc1',
      documentSlug: 'doc1',
      fileName: 'floor plan #2.jpg',
    })
    expect(key).toBe('org/org1/photo/location/loc1/doc1__floor_plan_2.jpg')
  })
})
