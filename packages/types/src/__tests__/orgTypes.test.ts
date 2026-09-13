import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY, formatOrgTypeLabel } from '../orgTypes.js'

describe('formatOrgTypeLabel', () => {
  const network = ORG_TYPE_BY_KEY.get('network')!.code
  const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code

  it('returns Practice Group when isPracticeGroup is true', () => {
    expect(formatOrgTypeLabel(network, true)).toBe('Practice Group')
  })

  it('returns the catalog name for a plain Network', () => {
    expect(formatOrgTypeLabel(network, false)).toBe('Network')
    expect(formatOrgTypeLabel(network)).toBe('Network')
  })

  it('returns the catalog name for a practice', () => {
    expect(formatOrgTypeLabel(aud, false)).toBe('Audiology Practice')
  })
})
