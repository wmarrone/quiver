import { describe, expect, it } from 'vitest'
import { finishRedactedLine, lineStillSensitive, redactErrorLine } from './guardErrorLine.js'

describe('redact_error_line_200 (Appendix A.6)', () => {
  it('keeps the first line after redacting a query URL and an email', () => {
    const input =
      'Timeout calling https://api.example.invalid/x?token=abc for jane.doe@example.org\nstack line'
    expect(redactErrorLine(input)).toBe('Timeout calling [redacted] for [redacted]')
    expect(redactErrorLine('\nsomething')).toBeNull()
    expect(redactErrorLine('   \r\nstack')).toBeNull()
    expect(redactErrorLine(null)).toBeNull()
  })

  it('redacts bearer tokens, prefixes, GUIDs, and digit runs, and truncates to 200', () => {
    expect(redactErrorLine('see bearer secret-token later')).toBe('see [redacted] later')
    expect(redactErrorLine('key sk_live_abc and eyJhbGci.payload')).toBe(
      'key [redacted] and [redacted]',
    )
    expect(redactErrorLine('id 11111111-2222-3333-4444-555555555555 end')).toBe('id [redacted] end')
    expect(redactErrorLine('code 1234567 end')).toBe('code [redacted] end')
    expect(redactErrorLine('see https://example.invalid/health')).toBe(
      'see https://example.invalid/health',
    )
    expect(redactErrorLine('a@b.co and c@d.co')).toBe('[redacted] and [redacted]')
    expect(redactErrorLine('jane.doe@example.org')).toBe('[redacted]')
    expect(redactErrorLine('a'.repeat(200))).toBe('a'.repeat(200))
    expect(redactErrorLine('b'.repeat(201))).toBe('b'.repeat(200))
    expect(redactErrorLine('plain line')).toBe('plain line')
  })

  it('nulls a redacted line that is empty or still sensitive', () => {
    expect(finishRedactedLine('')).toBeNull()
    expect(finishRedactedLine('123456')).toBeNull()
    expect(lineStillSensitive('123456')).toBe(true)
    expect(finishRedactedLine('ok')).toBe('ok')
    expect(lineStillSensitive('ok')).toBe(false)
    expect(finishRedactedLine('c'.repeat(201))).toBe('c'.repeat(200))
  })
})
