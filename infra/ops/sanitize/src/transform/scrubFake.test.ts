import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Digest } from './fakeFormats.js'
import { WRITE_PAGE } from '../sql/batchUpdate.js'
import { fitToMaxLength, resolveCollision, scrubBatch, updateScrubbedValues } from './scrubFake.js'
import { scrubEmailOrgDomain } from './rewriteAuthDomain.js'

const pepper = 'appendix-test-pepper'

function realHex(parts: readonly string[]): string {
  return createHmac('sha256', Buffer.from(pepper, 'utf8'))
    .update(parts.join('\u0000'), 'utf8')
    .digest('hex')
}

describe('scrubFake collision (QVR-19-AC29)', () => {
  it('retries once when a stub forces two source values onto one fake (A.5)', () => {
    const counters: Array<string | undefined> = []
    const digest: Digest = (_pepper, parts) => {
      counters.push(parts[3])
      if (parts.length === 3) return realHex(['cdr_patient', 'ehr_id', 'EHR-1001'])
      return realHex(parts)
    }
    const stored = scrubBatch({
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      format: 'opaque',
      maxLength: 32,
      unique: true,
      digest,
      rows: [
        { id: '1', value: 'EHR-1001', scopeKey: 'org-1' },
        { id: '2', value: 'EHR-2002', scopeKey: 'org-1' },
      ],
    })
    expect(stored.get('1')).toBe('3403525beb916f758281792e63bf7343')
    expect(stored.get('2')).toBe('44947473929e00e40874f268faf4fc09')
    expect(counters).toContain('1')
    expect(counters).not.toContain('2')
  })

  it('stores the counter-less digest when EHR-2002 is alone', () => {
    const stored = scrubBatch({
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      format: 'opaque',
      maxLength: 64,
      unique: true,
      rows: [{ id: '2', value: 'EHR-2002' }],
    })
    expect(stored.get('2')).toBe('5af6b6a13e2b208ce03d47528424c74a')
  })

  it('does not retry across a different unique-index scope or for a non-unique column', () => {
    const digest: Digest = (_pepper, parts) => {
      if (parts.length === 3) return realHex(['cdr_patient', 'ehr_id', 'EHR-1001'])
      return realHex(parts)
    }
    const scoped = scrubBatch({
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      format: 'opaque',
      maxLength: 32,
      unique: true,
      digest,
      rows: [
        { id: '1', value: 'EHR-1001', scopeKey: 'org-1' },
        { id: '2', value: 'EHR-2002', scopeKey: 'org-2' },
      ],
    })
    expect(scoped.get('1')).toBe('3403525beb916f758281792e63bf7343')
    expect(scoped.get('2')).toBe('3403525beb916f758281792e63bf7343')
    const loose = scrubBatch({
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      format: 'opaque',
      maxLength: 32,
      digest,
      rows: [
        { id: '1', value: 'EHR-1001' },
        { id: '2', value: 'EHR-2002' },
      ],
    })
    expect(loose.get('2')).toBe('3403525beb916f758281792e63bf7343')
  })

  it('keeps null and empty, ignores the row own current value, and retries on a stored fake', () => {
    const digest: Digest = () => realHex(['cdr_patient', 'ehr_id', 'EHR-1001'])
    const own = '3403525beb916f758281792e63bf7343'
    const kept = scrubBatch({
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      format: 'opaque',
      maxLength: 32,
      unique: true,
      digest,
      existingByScope: new Map([['org-1', new Set([own])]]),
      rows: [
        { id: '1', value: own, scopeKey: 'org-1' },
        { id: '2', value: null, scopeKey: 'org-1' },
        { id: '3', value: '', scopeKey: 'org-1' },
      ],
    })
    expect(kept.get('1')).toBe(own)
    expect(kept.get('2')).toBeNull()
    expect(kept.get('3')).toBe('')
    const blocked = scrubBatch({
      pepper,
      table: 'cdr_patient',
      column: 'ehr_id',
      format: 'opaque',
      maxLength: 32,
      unique: true,
      digest: (_pepper, parts) =>
        parts.length === 3 ? realHex(['cdr_patient', 'ehr_id', 'EHR-1001']) : realHex(parts),
      existingByScope: new Map([['org-1', new Set([own])]]),
      rows: [{ id: '9', value: 'EHR-1001', scopeKey: 'org-1' }],
    })
    expect(blocked.get('9')).toBe('12860c20851e86ef1d0d0d6fd34b9eea')
  })

  it('throws after counter 32 and when the fake does not fit', () => {
    const seen: Array<number | undefined> = []
    expect(() =>
      resolveCollision(
        (counter) => {
          seen.push(counter)
          return `v${counter ?? 'x'}`
        },
        () => true,
      ),
    ).toThrow(/collision attempts exhausted/)
    expect(seen.at(-1)).toBe(32)
    expect(seen).not.toContain(33)
    expect(
      resolveCollision(
        (counter) => `v${counter ?? 'x'}`,
        (fake) => fake !== 'v32',
      ),
    ).toBe('v32')
    expect(fitToMaxLength('abcd', null)).toBe('abcd')
    expect(fitToMaxLength('abcd', 4)).toBe('abcd')
    expect(() =>
      scrubBatch({
        pepper,
        table: 'user',
        column: 'cognito_sub',
        format: 'guid',
        maxLength: 8,
        rows: [{ id: '1', value: '11111111-2222-3333-4444-555555555555' }],
      }),
    ).toThrow(/CHARACTER_MAXIMUM_LENGTH/)
  })

  it('writes assignments through the SQL helper', async () => {
    const calls: Array<{ sql: string; params: readonly unknown[] }> = []
    await updateScrubbedValues(
      async (sql, params) => {
        calls.push({ sql, params })
      },
      '_sanitize_scrub_ac29',
      'ehr_id',
      'id',
      [
        { id: '1', value: '3403525beb916f758281792e63bf7343' },
        { id: '2', value: null },
      ],
    )
    expect(calls).toHaveLength(1)
    expect(calls[0]?.sql).toBe(
      'UPDATE `_sanitize_scrub_ac29` SET `ehr_id` = CASE `id` WHEN ? THEN ? WHEN ? THEN ? END WHERE `id` IN (?, ?)',
    )
    expect(calls[0]?.params).toEqual(['1', '3403525beb916f758281792e63bf7343', '2', null, '1', '2'])
    const paged: string[] = []
    const many = Array.from({ length: WRITE_PAGE + 1 }, (_item, index) => ({
      id: String(index),
      value: 'x',
    }))
    await updateScrubbedValues(
      async () => {
        paged.push('update')
      },
      't',
      'c',
      'id',
      many,
    )
    expect(paged).toHaveLength(2)
    await updateScrubbedValues(async () => undefined, 't', 'c', 'id', [])
    await expect(
      updateScrubbedValues(async () => undefined, 'bad name', 'c', 'id', []),
    ).rejects.toThrow(/unsafe SQL identifier/)
  })
})

describe('email_org_domain lookup (QVR-19-AC34)', () => {
  const rewritten = 'a32779b9e0447cc62a285fe8.example.com'
  const email = 'staff@clinic.example.org'

  it('uses the one active rewritten domain and example.invalid otherwise', () => {
    expect(
      scrubEmailOrgDomain({
        pepper,
        email,
        orgType: 1,
        authDomains: [{ domain: rewritten, deactivatedAt: null }],
      }),
    ).toBe('u5756b1181cfb688f@a32779b9e0447cc62a285fe8.example.com')
    expect(
      scrubEmailOrgDomain({
        pepper,
        email,
        orgType: 1,
        authDomains: [
          { domain: rewritten, deactivatedAt: null },
          { domain: 'old.example.org', deactivatedAt: '2020-01-01' },
        ],
      }),
    ).toBe('u5756b1181cfb688f@a32779b9e0447cc62a285fe8.example.com')
    expect(
      scrubEmailOrgDomain({
        pepper,
        email,
        orgType: 1,
        authDomains: [
          { domain: rewritten, deactivatedAt: null },
          { domain: 'second.example.org', deactivatedAt: null },
        ],
      }),
    ).toBe('u5756b1181cfb688f@example.invalid')
    expect(scrubEmailOrgDomain({ pepper, email, orgType: 1, authDomains: [] })).toBe(
      'u5756b1181cfb688f@example.invalid',
    )
    expect(
      scrubEmailOrgDomain({
        pepper,
        email,
        orgType: 0,
        authDomains: [{ domain: rewritten, deactivatedAt: null }],
      }),
    ).toBe('u5756b1181cfb688f@example.invalid')
    expect(
      scrubEmailOrgDomain({
        pepper,
        email: null,
        orgType: 1,
        authDomains: [{ domain: rewritten, deactivatedAt: null }],
      }),
    ).toBeNull()
    expect(scrubEmailOrgDomain({ pepper, email: '', orgType: 1, authDomains: [] })).toBe('')
  })
})
