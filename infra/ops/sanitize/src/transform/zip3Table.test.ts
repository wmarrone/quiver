import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CENSUS_DOWNLOAD_DATE,
  CENSUS_EDITION,
  assertZip3Sha,
  loadZip3Population,
  parseZip3Population,
  sha256Hex,
} from './zip3Table.js'

const JSON_SHA256 = '3ffbbd7b169f0a380375ec369cb82a297b3cf3ad1a9b8c61bbf827003cabdb18'
const CSV_SHA256 = 'b2898d5f711da8915089f7785340f9b3a1b7716f7757a88640c5582ee211564a'

describe('zip3 census table (QVR-19-AC13)', () => {
  it('locks the SHA-256 of zip3-population.json', () => {
    const loaded = loadZip3Population()
    const bytes = readFileSync(new URL('../../census/zip3-population.json', import.meta.url))
    const independent = createHash('sha256').update(bytes).digest('hex')
    expect(independent).toBe(JSON_SHA256)
    expect(loaded.sha256).toBe(JSON_SHA256)
    expect(sha256Hex(bytes)).toBe(JSON_SHA256)
    assertZip3Sha(bytes, JSON_SHA256)
    expect(() => assertZip3Sha(bytes, '0'.repeat(64))).toThrow(/SHA-256 mismatch/)
    expect(loaded.table['036']).toBe(13153)
    expect(loaded.table['100']).toBe(1603996)
  })

  it('records the edition, download date, roll-up, and both hashes in PROVENANCE.md', () => {
    const text = readFileSync(new URL('../../census/PROVENANCE.md', import.meta.url), 'utf8')
    const csv = readFileSync(new URL('../../census/dhc-zcta-p1.csv', import.meta.url))
    expect(createHash('sha256').update(csv).digest('hex')).toBe(CSV_SHA256)
    expect(text).toContain(CENSUS_DOWNLOAD_DATE)
    expect(text).toContain('2026-10-28')
    expect(text).toContain(CENSUS_EDITION)
    expect(text).toContain(JSON_SHA256)
    expect(text).toContain(CSV_SHA256)
    expect(text).toContain('first three')
  })

  it('rejects a table that is not a map of three-digit keys to counts', () => {
    expect(parseZip3Population('{"100":20}')).toEqual({ '100': 20 })
    expect(parseZip3Population('{}')).toEqual({})
    expect(() => parseZip3Population('[]')).toThrow(/object/)
    expect(() => parseZip3Population('null')).toThrow(/object/)
    expect(() => parseZip3Population('{"12":1}')).toThrow(/three digits/)
    expect(() => parseZip3Population('{"100":1.5}')).toThrow(/non-negative integer/)
    expect(() => parseZip3Population('{"100":-1}')).toThrow(/non-negative integer/)
    expect(() => parseZip3Population('{"100":"1"}')).toThrow(/non-negative integer/)
  })
})
