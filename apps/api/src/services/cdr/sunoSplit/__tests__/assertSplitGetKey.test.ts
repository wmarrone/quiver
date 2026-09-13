import { describe, expect, it } from 'vitest'
import { encodeSunoPracticeIdSegment, SUNO_ARCHIVE_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'
import { assertArchiveGetKey, assertSplitGetKey } from '../assertSplitGetKey'

describe('assertSplitGetKey', () => {
  it('allows a split-prefix key bound to the claimed practice', () => {
    expect(() =>
      assertSplitGetKey(`${SUNO_SPLIT_PREFIX}1663/patient/2026_09_04_04_02_39_v1.csv`, '1663'),
    ).not.toThrow()
    expect(encodeSunoPracticeIdSegment('1663')).toBe('1663')
  })

  it('refuses a wrong practice segment', () => {
    expect(() =>
      assertSplitGetKey(`${SUNO_SPLIT_PREFIX}1663/patient/2026_09_04_04_02_39_v1.csv`, '4204'),
    ).toThrow('practice mismatch')
  })

  it('refuses an empty claim', () => {
    expect(() =>
      assertSplitGetKey(`${SUNO_SPLIT_PREFIX}1663/patient/2026_09_04_04_02_39_v1.csv`, ''),
    ).toThrow('claimed practice')
  })

  it('refuses archive and inbound with a non-sage prefix', () => {
    expect(() => assertSplitGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`, '1663')).toThrow(
      'file-relay:',
    )
    expect(() => assertSplitGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`, '1663')).not.toThrow(
      'sage-publish',
    )
    expect(() => assertSplitGetKey('partners/suno/inbound/sale.csv', '1663')).toThrow('file-relay:')
    expect(() => assertSplitGetKey('partners/suno/inbound/sale.csv', '1663')).toThrow('split-prefix')
  })
})

describe('assertArchiveGetKey', () => {
  it('allows an archive-prefix key and refuses inbound', () => {
    expect(() => assertArchiveGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`)).not.toThrow()
    expect(() => assertArchiveGetKey('partners/suno/inbound/sale.csv')).toThrow('inbound')
    expect(() =>
      assertArchiveGetKey(`${SUNO_SPLIT_PREFIX}1663/sale/2026_09_04_04_02_39_v1.csv`),
    ).toThrow('archive-prefix')
  })
})
