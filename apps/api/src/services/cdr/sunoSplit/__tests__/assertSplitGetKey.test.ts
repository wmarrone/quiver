import { describe, expect, it } from 'vitest'
import { SUNO_ARCHIVE_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'
import { assertArchiveGetKey, assertSplitGetKey } from '../assertSplitGetKey'

describe('assertSplitGetKey', () => {
  it('allows a split-prefix key', () => {
    expect(() =>
      assertSplitGetKey(`${SUNO_SPLIT_PREFIX}1663/patient/2026_09_04_04_02_39_v1.csv`),
    ).not.toThrow()
  })

  it('refuses archive and inbound with a non-sage prefix', () => {
    expect(() => assertSplitGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`)).toThrow('file-relay:')
    expect(() => assertSplitGetKey(`${SUNO_ARCHIVE_PREFIX}sale.csv/v1`)).not.toThrow('sage-publish')
    expect(() => assertSplitGetKey('partners/suno/inbound/sale.csv')).toThrow('file-relay:')
    expect(() => assertSplitGetKey('partners/suno/inbound/sale.csv')).toThrow('split-prefix')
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
