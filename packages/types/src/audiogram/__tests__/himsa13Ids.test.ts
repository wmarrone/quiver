import { describe, expect, it } from 'vitest'
import { HIMSA_13_RECORD_IDS } from '../himsa13Ids.js'

describe('HIMSA_13_RECORD_IDS', () => {
  it('lists HIMSA01 through HIMSA31 with no paths', () => {
    expect(HIMSA_13_RECORD_IDS).toHaveLength(31)
    expect(HIMSA_13_RECORD_IDS.map((row) => row.id)).toEqual(
      Array.from({ length: 31 }, (_, index) => `HIMSA${String(index + 1).padStart(2, '0')}`),
    )
    for (const row of HIMSA_13_RECORD_IDS) {
      expect(row.name.includes('/')).toBe(false)
      expect(row.name.includes('<')).toBe(false)
    }
    expect(HIMSA_13_RECORD_IDS[0]).toEqual({ id: 'HIMSA01', name: 'Measure6.4.0' })
    expect(HIMSA_13_RECORD_IDS[1]).toEqual({ id: 'HIMSA02', name: 'OtometricsMeasure6.4.0' })
    expect(HIMSA_13_RECORD_IDS[2]).toEqual({ id: 'HIMSA03', name: 'Unity6.4.0' })
    expect(HIMSA_13_RECORD_IDS[3]).toEqual({
      id: 'HIMSA04',
      name: 'INNOFORCE ENTstatistics 6.0',
    })
    expect(HIMSA_13_RECORD_IDS[4]?.name).toBe('synthetic-05')
    expect(HIMSA_13_RECORD_IDS[30]?.name).toBe('synthetic-31')
  })
})
