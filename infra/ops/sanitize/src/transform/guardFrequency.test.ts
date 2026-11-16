import { describe, expect, it } from 'vitest'
import { applyMinCount5OrFake, replaceRareValue } from './guardFrequency.js'

const pepper = 'appendix-test-pepper'

describe('min_count_5_or_fake (Appendix A.6)', () => {
  it('keeps a value that appears 5 times and replaces a rarer value with opaque', () => {
    const common = 'Hearing aid fitting'
    const rare = 'Rare note xyz'
    const stored = applyMinCount5OrFake({
      pepper,
      table: 'cdr_fee_mapping',
      column: 'description',
      maxLength: 255,
      unique: true,
      values: [common, common, common, common, common, rare, null],
    })
    expect(stored.slice(0, 5)).toEqual([common, common, common, common, common])
    expect(stored[5]).toBe('6bee756a0edad74c8e54cad912e6ccb3')
    expect(stored[6]).toBeNull()
  })

  it('fakes a value that appears four times', () => {
    const rare = 'Only four'
    const stored = applyMinCount5OrFake({
      pepper,
      table: 'cdr_fee_mapping',
      column: 'description',
      maxLength: 8,
      unique: false,
      values: [rare, rare, rare, rare],
    })
    expect(new Set(stored).size).toBe(1)
    expect(stored[0]).toMatch(/^[0-9a-f]{8}$/)
    expect(stored[0]).not.toBe(rare)
  })

  it('uses the same keep-or-fake rule for one paged value', () => {
    const input = {
      pepper,
      table: 'label',
      column: 'name',
      maxLength: 32,
      unique: false,
    }
    const counts = new Map([
      ['common', 5],
      ['rare', 1],
    ])
    expect(replaceRareValue('common', counts, input)).toBe('common')
    expect(replaceRareValue(null, counts, input)).toBeNull()
    expect(replaceRareValue('rare', counts, input)).not.toBe('rare')
  })
})
