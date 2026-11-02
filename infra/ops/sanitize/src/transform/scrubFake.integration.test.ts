import { createHmac } from 'node:crypto'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { Digest } from './fakeFormats.js'
import { scrubBatch, updateScrubbedValues } from './scrubFake.js'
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
      maxLength: 32,
      unique: true,
      rows: [{ id: '2', value: 'EHR-2002' }],
    })
    expect(stored.get('2')).toBe('5af6b6a13e2b208ce03d47528424c74a')
  })
})

describe('email_org_domain (QVR-19-AC34)', () => {
  const rewritten = 'a32779b9e0447cc62a285fe8.example.com'
  const email = 'staff@clinic.example.org'

  it('keeps one active domain, ignores deactivated rows, and uses example.invalid otherwise', () => {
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
          { domain: 'retired.example.org', deactivatedAt: new Date('2020-01-01T00:00:00Z') },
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
    expect(scrubEmailOrgDomain({ pepper, email: null, orgType: 1, authDomains: [] })).toBeNull()
  })
})

describe.skipIf(!process.env.DB_HOST)('scrubFake mysql2', () => {
  it('writes the A.5 fakes through mysql2', async () => {
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? '',
      database: process.env.DB_NAME ?? 'quiver_sanitize',
    })
    const digest: Digest = (_pepper, parts) =>
      parts.length === 3 ? realHex(['cdr_patient', 'ehr_id', 'EHR-1001']) : realHex(parts)
    try {
      await conn.query('DROP TABLE IF EXISTS `_sanitize_scrub_ac29`')
      await conn.query(
        'CREATE TABLE `_sanitize_scrub_ac29` (id INT NOT NULL PRIMARY KEY, org_id INT NOT NULL, ehr_id VARCHAR(32) NOT NULL, UNIQUE KEY uq_org_ehr (org_id, ehr_id))',
      )
      await conn.query(
        'INSERT INTO `_sanitize_scrub_ac29` (id, org_id, ehr_id) VALUES (1, 7, ?), (2, 7, ?)',
        ['EHR-1001', 'EHR-2002'],
      )
      const [existing] = await conn.query(
        'SELECT ehr_id FROM `_sanitize_scrub_ac29` WHERE org_id = 7',
      )
      const prior = new Set((existing as Array<{ ehr_id: string }>).map((row) => row.ehr_id))
      const stored = scrubBatch({
        pepper,
        table: 'cdr_patient',
        column: 'ehr_id',
        format: 'opaque',
        maxLength: 32,
        unique: true,
        digest,
        existingByScope: new Map([['org-7', prior]]),
        rows: [
          { id: '1', value: 'EHR-1001', scopeKey: 'org-7' },
          { id: '2', value: 'EHR-2002', scopeKey: 'org-7' },
        ],
      })
      await updateScrubbedValues(
        async (sql, params) => {
          await conn.query(sql, params as string[])
        },
        '_sanitize_scrub_ac29',
        'ehr_id',
        'id',
        [...stored.entries()].map(([id, value]) => ({ id, value })),
      )
      const [rows] = await conn.query('SELECT id, ehr_id FROM `_sanitize_scrub_ac29` ORDER BY id')
      expect(rows).toEqual([
        { id: 1, ehr_id: '3403525beb916f758281792e63bf7343' },
        { id: 2, ehr_id: '44947473929e00e40874f268faf4fc09' },
      ])
    } finally {
      await conn.query('DROP TABLE IF EXISTS `_sanitize_scrub_ac29`')
      await conn.end()
    }
  })
})
