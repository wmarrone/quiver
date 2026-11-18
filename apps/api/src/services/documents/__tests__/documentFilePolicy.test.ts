import { describe, expect, it } from 'vitest'
import { canonicalDownloadFileName, fileNameMatchesContentType } from '../documentFilePolicy'

describe('document file policy', () => {
  it('QVR-167-AC6 rejects a missing, unknown, or mismatched extension', () => {
    expect(fileNameMatchesContentType('report', 'application/pdf')).toBe(false)
    expect(fileNameMatchesContentType('report.html', 'application/pdf')).toBe(false)
    expect(fileNameMatchesContentType('report.exe', 'application/pdf')).toBe(false)
    expect(fileNameMatchesContentType('report.pdf.exe', 'application/pdf')).toBe(false)
    expect(fileNameMatchesContentType('Report.PDF', 'application/pdf')).toBe(true)
    expect(fileNameMatchesContentType('photo.jpeg', 'image/jpeg')).toBe(true)
    expect(fileNameMatchesContentType('photo.jpg', 'image/jpeg')).toBe(true)
  })

  it('uses jpg as the canonical jpeg extension and keeps a matching one', () => {
    expect(canonicalDownloadFileName('Photo.JPEG', 'image/jpeg')).toBe('Photo.jpeg')
    expect(canonicalDownloadFileName('scan.png', 'image/jpeg')).toBe('scan.jpg')
    expect(canonicalDownloadFileName('lease.pdf', 'application/pdf')).toBe('lease.pdf')
  })
})
