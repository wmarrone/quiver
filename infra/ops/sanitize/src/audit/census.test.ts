import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { censusFromText, readCensusDir } from './census.js'
import { purposeCheck } from './purposeCheck.js'

describe('census and purpose', () => {
  it('reads the edition and rejects a bad table or a purpose that looks like a secret', () => {
    const info = censusFromText(
      '# comment\n\nProduct: 2020 Census Demographic and Housing Characteristics File.\n\nEdition: 2020 Census DHC Table P1 (DECENNIALDHC2020.P1). The national package.\n',
      Buffer.from('{"100":20000,"000":10}'),
    )
    expect(info.edition).toBe('2020 Census DHC Table P1 (DECENNIALDHC2020.P1)')
    expect(info.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(info.populations['100']).toBe(20000)
    expect(() => censusFromText('# only\n', Buffer.from('{"100":1}'))).toThrow(/edition/)
    expect(() => censusFromText('Edition: 2020 Census DHC Table P1\n', Buffer.from('[]'))).toThrow(
      /not an object/,
    )
    expect(() =>
      censusFromText('Edition: 2020 Census DHC Table P1\n', Buffer.from('{"12":1}')),
    ).toThrow(/bad row/)
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-census-'))
    writeFileSync(join(dir, 'zip3-population.json'), '{"100":20000}')
    writeFileSync(join(dir, 'PROVENANCE.md'), 'Edition: 2020 Census DHC Table P1\n')
    expect(readCensusDir(dir).edition).toBe('2020 Census DHC Table P1')
    const censusDir = join(dirname(fileURLToPath(import.meta.url)), '../../census')
    expect(readCensusDir(censusDir).edition).toBe('2020 Census DHC Table P1 (DECENNIALDHC2020.P1)')
    expect(readCensusDir(dir).populations['100']).toBe(20000)
    expect(() => purposeCheck('x'.repeat(201))).toThrow(/200/)
    expect(() => purposeCheck('https://example.invalid/a')).toThrow(/URL/)
    expect(() => purposeCheck('id 123e4567-e89b-12d3-a456-426614174000')).toThrow(/GUID/)
    expect(() => purposeCheck('code 123456')).toThrow(/6 or more/)
    expect(() => purposeCheck('QA walk of the audiology report')).not.toThrow()
  })
})
