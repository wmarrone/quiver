import { describe, expect, it } from 'vitest'
import { listFilename } from '@quiver/types'
import { contentDisposition, marketingCsvDisposition } from './contentDisposition.js'

const CHICAGO_BOUNDARY = new Date('2026-10-15T04:30:00.000Z')

describe('contentDisposition', () => {
  it('keeps an ordinary document name and drops quotes, slashes, and controls', () => {
    expect(contentDisposition('inline', 'lease.pdf')).toBe('inline; filename="lease.pdf"')
    expect(contentDisposition('attachment', 'a"b\\c\r\n\u0000\u0085\u2028\u2029d')).toBe(
      'attachment; filename="abcd"',
    )
    expect(contentDisposition('inline', 'plan\u202E.pdf')).toBe('inline; filename="plan\u202E.pdf"')
    expect(contentDisposition('inline', 'note\u200B.pdf')).toBe('inline; filename="note\u200B.pdf"')
    expect(contentDisposition('inline', '"')).toBe('inline; filename=""')
    expect(contentDisposition('inline', 'lease.pdf')).not.toContain('filename*')
  })
})

describe('marketingCsvDisposition', () => {
  it('passes a generated name and fails closed otherwise', () => {
    const filename = listFilename('Hearing Aid Upgrades (2025+)', CHICAGO_BOUNDARY)
    expect(marketingCsvDisposition(filename, CHICAGO_BOUNDARY)).toBe(
      `attachment; filename="${filename}"`,
    )
    expect(marketingCsvDisposition('../secret.csv', CHICAGO_BOUNDARY)).toBe(
      'attachment; filename="support-list_2026-10-14.csv"',
    )
    expect(marketingCsvDisposition('List.download.csv', CHICAGO_BOUNDARY)).toBe(
      'attachment; filename="support-list_2026-10-14.csv"',
    )
  })
})
