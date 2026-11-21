import { describe, expect, it } from 'vitest'
import {
  FAKE_FORMAT_REGEX,
  isFakeFormat,
  opaqueWidth,
  renderFake,
  type FakeFormat,
} from './fakeFormats.js'

const pepper = 'appendix-test-pepper'

const appendix: Array<{
  format: FakeFormat
  table: string
  column: string
  value: string
  expected: string
  maxLength?: number
  emailDomain?: string
}> = [
  {
    format: 'guid',
    table: 'user',
    column: 'cognito_sub',
    value: '11111111-2222-3333-4444-555555555555',
    expected: '817e1284-1002-097d-bfa5-f0a55efd3f19',
  },
  {
    format: 'email',
    table: 'cdr_patient',
    column: 'email',
    value: 'jane.doe@example.org',
    expected: 'f3c2986e618eaa579@example.invalid',
  },
  {
    format: 'email_org_domain',
    table: 'user',
    column: 'email',
    value: 'staff@clinic.example.org',
    emailDomain: 'a32779b9e0447cc62a285fe8.example.com',
    expected: 'u5756b1181cfb688f@a32779b9e0447cc62a285fe8.example.com',
  },
  {
    format: 'phone',
    table: 'cdr_patient',
    column: 'phone',
    value: '555-010-0000',
    expected: '+15555557019',
  },
  {
    format: 'phone_ext',
    table: 'contact',
    column: 'phone_ext',
    value: '123',
    expected: '482',
  },
  {
    format: 'name_part',
    table: 'cdr_patient',
    column: 'given_name',
    value: 'Jane',
    expected: 'N341ba377',
  },
  {
    format: 'short_label',
    table: 'contact',
    column: 'title',
    value: 'Dr',
    expected: 'Scab',
  },
  {
    format: 'name_full',
    table: 'cdr_patient',
    column: 'display_full_name',
    value: 'Jane Doe',
    expected: 'Nfabed6e0 N8cda8f80',
  },
  {
    format: 'address',
    table: 'cdr_patient',
    column: 'address_line1',
    value: '12 Elm Street',
    expected: '696 Fake St 06be',
  },
  {
    format: 'city',
    table: 'cdr_patient',
    column: 'city',
    value: 'Springfield',
    expected: 'Fake City 03ed',
  },
  {
    format: 'free_text',
    table: 'cdr_visit',
    column: 'notes',
    value: 'Patient reports ringing',
    expected: '[redacted 93307ece]',
  },
  {
    format: 'ip',
    table: 'audit_log',
    column: 'ip_address',
    value: '203.0.113.9',
    expected: '192.0.2.241',
  },
  {
    format: 'opaque',
    table: 'cdr_patient',
    column: 'ehr_id',
    value: 'EHR-1001',
    maxLength: 32,
    expected: '3403525beb916f758281792e63bf7343',
  },
  {
    format: 'opaque',
    table: 'cdr_patient',
    column: 'ehr_id',
    value: 'EHR-1001',
    maxLength: 16,
    expected: '3403525beb916f75',
  },
  {
    format: 'serial',
    table: 'cdr_patient_device',
    column: 'serial_number',
    value: 'SN-ABC-123',
    expected: 'SN9177187463',
  },
  {
    format: 'tax_id',
    table: 'location',
    column: 'tax_id',
    value: '12-3456789',
    expected: '00-0005062',
  },
  {
    format: 'url',
    table: 'cdr_patient',
    column: 'photo_url',
    value: 'https://x.example.org/p.jpg',
    expected: 'https://example.invalid/5096e4680b4788e6',
  },
]

describe('fake formats (Appendix A.3)', () => {
  it.each(appendix)('$format stores the worked value and matches its regex', (row) => {
    const stored = renderFake({
      format: row.format,
      pepper,
      table: row.table,
      column: row.column,
      value: row.value,
      maxLength: row.maxLength,
      emailDomain: row.emailDomain,
    })
    const regex = FAKE_FORMAT_REGEX[row.format]
    expect(stored).toBe(row.expected)
    expect(stored).toMatch(regex)
    expect(regex.test(`${stored}x`)).toBe(false)
    expect(regex.test(`x${stored}`)).toBe(false)
  })

  it('sizes opaque from the column maximum', () => {
    expect(opaqueWidth(64, false)).toBe(32)
    expect(opaqueWidth(null, false)).toBe(32)
    expect(opaqueWidth(undefined, true)).toBe(32)
    expect(opaqueWidth(10, false)).toBe(10)
    expect(opaqueWidth(10, true)).toBe(16)
    expect(opaqueWidth(4, false)).toBe(8)
    const base = {
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      value: 'EHR-1001',
      format: 'opaque' as const,
    }
    expect(renderFake({ ...base, maxLength: 64 })).toBe('3403525beb916f758281792e63bf7343')
    expect(renderFake({ ...base, maxLength: 10, unique: false })).toBe('3403525beb')
    expect(renderFake({ ...base, maxLength: 10, unique: true })).toBe('3403525beb916f75')
    expect(renderFake({ ...base, maxLength: 4 })).toBe('3403525b')
  })

  it('uses example.invalid when the org domain is missing', () => {
    const base = {
      format: 'email_org_domain' as const,
      pepper,
      table: 'user',
      column: 'email',
      value: 'staff@clinic.example.org',
    }
    expect(renderFake(base)).toBe('u5756b1181cfb688f@example.invalid')
    expect(renderFake({ ...base, emailDomain: '' })).toBe('u5756b1181cfb688f@example.invalid')
    expect(FAKE_FORMAT_REGEX.email_org_domain.test('u5756b1181cfb688f@example.invalid')).toBe(true)
  })

  it('honors a stubbed digest for digits and the ip octet', () => {
    const digest = () => '0000000a' + '0'.repeat(56)
    expect(
      renderFake({
        format: 'phone',
        pepper,
        table: 'cdr_patient',
        column: 'phone',
        value: '555-010-0000',
        digest,
      }),
    ).toBe('+15555550010')
    const octet = (hex: string) =>
      renderFake({
        format: 'ip',
        pepper,
        table: 'audit_log',
        column: 'ip_address',
        value: '203.0.113.9',
        digest: () => hex,
      })
    expect(octet('000000ff' + '0'.repeat(56))).toBe('192.0.2.255')
    expect(octet('00000100' + '0'.repeat(56))).toBe('192.0.2.0')
  })

  it('rejects an unknown format name', () => {
    expect(isFakeFormat('email')).toBe(true)
    expect(isFakeFormat('email2')).toBe(false)
    expect(() =>
      renderFake({
        format: 'email2' as FakeFormat,
        pepper,
        table: 'user',
        column: 'email',
        value: 'a@b.co',
      }),
    ).toThrow(/unknown fake_format/)
  })
})
