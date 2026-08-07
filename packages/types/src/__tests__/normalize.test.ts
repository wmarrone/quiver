import { describe, expect, it } from 'vitest'
import {
  formatEin,
  formatUsPhone,
  normalizeDollarsToCents,
  normalizeEin,
  normalizeText,
  normalizeTrimmed,
  normalizeUrl,
  normalizeUsFax,
  normalizeUsPhone,
  normalizeUsPostalCode,
  normalizeUsState,
} from '../normalize/index.js'

describe('normalizeUsPhone', () => {
  it('normalizes national format to E.164', () => {
    const r = normalizeUsPhone('(614) 555-1234')
    expect(r.ok).toBe(true)
    expect(r.value).toEqual({ e164: '+16145551234', ext: null })
    expect(r.changed).toBe(true)
  })

  it('tolerates leading +1 / 1', () => {
    expect(normalizeUsPhone('+1 614 555 1234').value?.e164).toBe('+16145551234')
    expect(normalizeUsPhone('16145551234').value?.e164).toBe('+16145551234')
  })

  it('extracts each extension syntax', () => {
    for (const raw of [
      '6145551234 x203',
      '6145551234 X203',
      '6145551234 ext 203',
      '6145551234 ext. 203',
      '6145551234 extension 203',
      '6145551234#203',
    ]) {
      const r = normalizeUsPhone(raw)
      expect(r.ok, raw).toBe(true)
      expect(r.value).toEqual({ e164: '+16145551234', ext: '203' })
    }
  })

  it('rejects wrong digit counts and invalid NANP', () => {
    expect(normalizeUsPhone('5551234').ok).toBe(false)
    expect(normalizeUsPhone('06145551234').ok).toBe(false)
    expect(normalizeUsPhone('6140551234').ok).toBe(false)
  })

  it('treats empty as null', () => {
    const r = normalizeUsPhone('  ')
    expect(r.ok).toBe(true)
    expect(r.value).toBeNull()
  })
})

describe('normalizeUsFax', () => {
  it('returns E.164 and drops extension', () => {
    const r = normalizeUsFax('614-555-1234 x9')
    expect(r.ok).toBe(true)
    expect(r.value).toBe('+16145551234')
  })
})

describe('formatUsPhone', () => {
  it('formats E.164 with optional extension', () => {
    expect(formatUsPhone('+16145551234')).toBe('(614) 555-1234')
    expect(formatUsPhone('+16145551234', '203')).toBe('(614) 555-1234 x203')
  })

  it('passes unparseable input through', () => {
    expect(formatUsPhone('not-a-phone')).toBe('not-a-phone')
  })
})

describe('normalizeUsState', () => {
  it('accepts codes and full names case-insensitively', () => {
    expect(normalizeUsState('OH').value).toBe('OH')
    expect(normalizeUsState('oh').value).toBe('OH')
    expect(normalizeUsState('Ohio').value).toBe('OH')
    expect(normalizeUsState(' ohio ').value).toBe('OH')
    expect(normalizeUsState('Ohio').changed).toBe(true)
    expect(normalizeUsState('OH').changed).toBe(false)
  })

  it('rejects unknown values', () => {
    expect(normalizeUsState('ZZ').ok).toBe(false)
  })
})

describe('normalizeUsPostalCode', () => {
  it('accepts ZIP5 and ZIP+4 forms', () => {
    expect(normalizeUsPostalCode('43215').value).toBe('43215')
    expect(normalizeUsPostalCode('43215-1234').value).toBe('43215-1234')
    expect(normalizeUsPostalCode('432151234').value).toBe('43215-1234')
    expect(normalizeUsPostalCode('432151234').changed).toBe(true)
  })

  it('rejects ambiguous lengths', () => {
    expect(normalizeUsPostalCode('4321').ok).toBe(false)
    expect(normalizeUsPostalCode('432151').ok).toBe(false)
  })
})

describe('normalizeUrl', () => {
  it('defaults scheme, lowercases host, strips bare trailing slash', () => {
    const r = normalizeUrl('Example.COM/Path')
    expect(r.ok).toBe(true)
    expect(r.value).toBe('https://example.com/Path')
  })

  it('strips trailing slash on origin-only URLs', () => {
    expect(normalizeUrl('https://example.com/').value).toBe('https://example.com')
  })

  it('rejects invalid URLs', () => {
    expect(normalizeUrl('not a url').ok).toBe(false)
  })
})

describe('normalizeEin / formatEin', () => {
  it('stores digits-only and formats for display', () => {
    const r = normalizeEin('12-3456789')
    expect(r.value).toBe('123456789')
    expect(formatEin(r.value)).toBe('12-3456789')
  })

  it('rejects wrong length', () => {
    expect(normalizeEin('12345').ok).toBe(false)
  })
})

describe('normalizeText / normalizeTrimmed', () => {
  it('collapses internal whitespace', () => {
    const r = normalizeText('  Main   Street  Clinic  ')
    expect(r.value).toBe('Main Street Clinic')
    expect(r.changed).toBe(true)
  })

  it('trim-only preserves interior spaces for identifiers', () => {
    const r = normalizeTrimmed('  AB  CD  ')
    expect(r.value).toBe('AB  CD')
  })
})

describe('normalizeDollarsToCents', () => {
  it('parses plain and formatted dollars', () => {
    expect(normalizeDollarsToCents('150.50').value).toBe('15050')
    expect(normalizeDollarsToCents('$1,234.56').value).toBe('123456')
    expect(normalizeDollarsToCents('(12.5)').value).toBe('-1250')
    expect(normalizeDollarsToCents('10').value).toBe('1000')
  })

  it('treats empty as null and rejects bad input', () => {
    expect(normalizeDollarsToCents('  ')).toEqual({ ok: true, value: null, changed: false })
    expect(normalizeDollarsToCents('1.005').ok).toBe(false)
    expect(normalizeDollarsToCents('abc').ok).toBe(false)
  })

  it('marks changed when formatting is stripped', () => {
    expect(normalizeDollarsToCents('$10.00').changed).toBe(true)
    expect(normalizeDollarsToCents('1000').changed).toBe(true) // dollars → cents string differs
  })
})
