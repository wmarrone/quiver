import { describe, expect, it } from 'vitest'
import {
  NPI_INVALID_MESSAGE,
  NPI_MAX_INPUT_LENGTH,
  isValidNpi,
  patchStaffProfileRequestSchema,
} from '../index.js'

describe('NPI validation (QVR-152-UNIT-01)', () => {
  it('accepts CMS public example 1234567893 and valid leading-2 NPIs', () => {
    expect(isValidNpi('1234567893')).toBe(true)
    expect(isValidNpi(' 1234567893 ')).toBe(true)
    // Leading 2 NPI with valid 80840 Luhn check digit:
    // 80840 (sum 24) + 2*2 (4) = 28 -> check digit 2
    expect(isValidNpi('2000000002')).toBe(true)

    const ok = patchStaffProfileRequestSchema.safeParse({ npiNumber: ' 1234567893 ' })
    expect(ok.success).toBe(true)
    if (ok.success) {
      expect(ok.data.npiNumber).toBe('1234567893')
    }

    const cleared = patchStaffProfileRequestSchema.safeParse({ npiNumber: null })
    expect(cleared.success).toBe(true)
    if (cleared.success) {
      expect(cleared.data.npiNumber).toBeNull()
    }
  })

  it('rejects wrong check digit, plain-10-digit Luhn without 80840, wrong length, letters, bad leading digit, empty/whitespace, and over-long input without echoing value', () => {
    // 1234567897 satisfies plain 10-digit Luhn (without 80840 prefix) but fails CMS 80840 Luhn.
    const invalidInputs: unknown[] = [
      '1234567890', // wrong check digit
      '1234567897', // plain 10-digit Luhn (fails 80840)
      '123456789', // 9 digits
      '12345678930', // 11 digits
      '123456789A', // letters
      '0234567891', // leading 0
      '3234567899', // leading 3
      '9234567895', // leading 9
      '', // empty string
      '   ', // whitespace only
      '1'.repeat(NPI_MAX_INPUT_LENGTH + 1), // exceeds 32-char cap
      1234567893, // non-string
      {}, // object
    ]

    for (const candidate of invalidInputs) {
      expect(isValidNpi(candidate), `expected invalid: ${String(candidate)}`).toBe(false)
      const parsed = patchStaffProfileRequestSchema.safeParse({ npiNumber: candidate })
      expect(parsed.success, `expected schema reject: ${String(candidate)}`).toBe(false)
      if (!parsed.success) {
        const joined = parsed.error.issues.map((i) => i.message).join(' | ')
        expect(joined).toBe(NPI_INVALID_MESSAGE)
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          expect(joined).not.toContain(candidate.trim())
        }
      }
    }
  })

  it('rejects empty PATCH body and unknown keys (.strict())', () => {
    expect(patchStaffProfileRequestSchema.safeParse({}).success).toBe(false)
    expect(
      patchStaffProfileRequestSchema.safeParse({ npiNumber: '1234567893', extra: 'x' }).success,
    ).toBe(false)
  })
})
