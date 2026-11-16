import { describe, expect, it } from 'vitest'
import { generalizeZip } from './generalizeZip.js'
import { loadZip3Population } from './zip3Table.js'

const census = { '100': 250000, '555': 20000, '999': 12000 }

describe('generalizeZip (QVR-19-AC12, QVR-19-AC14, QVR-19-AC32)', () => {
  it('applies the Appendix A.2 fixture, including a missing ZIP3', () => {
    expect(generalizeZip('10001', 'US', census)).toBe('100')
    expect(generalizeZip('10001-4321', 'US', census)).toBe('100')
    expect(generalizeZip('100014321', 'US', census)).toBe('100')
    expect(generalizeZip('55512', 'US', census)).toBe('555')
    expect(generalizeZip('99950', 'US', census)).toBe('000')
    expect(generalizeZip('12345', 'US', census)).toBe('000')
    expect(generalizeZip('12345-6789', 'US', census)).toBe('000')
    expect(generalizeZip('ABCDE', 'US', census)).toBeNull()
    expect(generalizeZip('1234', 'US', census)).toBeNull()
    expect(generalizeZip('', 'US', census)).toBeNull()
    expect(generalizeZip('10001', 'Canada', census)).toBeNull()
  })

  it('nulls non-US, empty, and malformed ZIP+4 values and keeps a leading zero', () => {
    expect(generalizeZip('10001', null, census)).toBe('100')
    expect(generalizeZip(null, 'US', census)).toBeNull()
    expect(generalizeZip(' 10001 ', ' US ', census)).toBe('100')
    expect(generalizeZip('10001', '', census)).toBeNull()
    expect(generalizeZip('12345-678', 'US', census)).toBeNull()
    expect(generalizeZip('12345-67890', 'US', census)).toBeNull()
    expect(generalizeZip('00601', 'USA', { '006': 20000 })).toBe('006')
    expect(generalizeZip('00601', 'United States', { '006': 19999 })).toBe('000')
  })

  it('uses the committed census table for an under-20k ZIP3 and one at or above', () => {
    const { table } = loadZip3Population()
    expect(table['036']).toBe(13153)
    expect(generalizeZip('03601', 'US', table)).toBe('000')
    expect(table['100']).toBe(1603996)
    expect(generalizeZip('10001', 'US', table)).toBe('100')
    expect(table['006']).toBe(1086416)
    expect(generalizeZip('00601', 'US', table)).toBe('006')
  })
})
