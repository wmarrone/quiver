import { describe, expect, it } from 'vitest'
import { parseOrgSelector, trailingPrecomputeRange } from '../precomputeVcpPlanner'

describe('trailingPrecomputeRange', () => {
  it('returns 13 months ending at the current UTC month by default window math', () => {
    const asOf = new Date(Date.UTC(2026, 6, 23)) // Jul 2026
    const { from, to } = trailingPrecomputeRange(13, asOf)
    expect(to).toEqual({ year: 2026, month: 7 })
    expect(from).toEqual({ year: 2025, month: 7 })
  })

  it('handles year rollover for short windows', () => {
    const asOf = new Date(Date.UTC(2026, 0, 15)) // Jan 2026
    const { from, to } = trailingPrecomputeRange(3, asOf)
    expect(to).toEqual({ year: 2026, month: 1 })
    expect(from).toEqual({ year: 2025, month: 11 })
  })
})

describe('parseOrgSelector', () => {
  it('parses numeric ids', () => {
    expect(parseOrgSelector('42')).toEqual({ orgIds: [42] })
  })

  it('parses slugs', () => {
    expect(parseOrgSelector('river-hearing')).toEqual({ orgSlug: 'river-hearing' })
  })

  it('ignores blank', () => {
    expect(parseOrgSelector('  ')).toEqual({})
  })
})
