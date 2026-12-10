import {
  buildOpsOwnerOptions,
  isOwnerScopedByContext,
  matchesOpsOwnerFilter,
  OPS_OWNER_ALL,
  OPS_OWNER_NETWORK_WIDE,
  opsOwnerKey,
  opsOwnerLabel,
  resolveEffectiveOwnerFilter,
  shouldShowOpsOwnerFilter,
} from '@/components/operational/opsOwnerFilter'
import { describe, expect, it } from 'vitest'

describe('opsOwnerFilter (QVR-296-AC11, AC12, AC14, P1)', () => {
  it('detects context scoping on practice, location, or operating unit only', () => {
    expect(isOwnerScopedByContext(undefined)).toBe(false)
    expect(isOwnerScopedByContext({})).toBe(false)
    expect(isOwnerScopedByContext({ tagSlug: 'tag-1' })).toBe(false)
    expect(isOwnerScopedByContext({ practiceSlug: 'prac-a' })).toBe(true)
    expect(isOwnerScopedByContext({ locationSlug: 'loc-1' })).toBe(true)
    expect(isOwnerScopedByContext({ operatingUnitSlug: 'ou-1' })).toBe(true)
  })

  it('computes column labels and filter keys without colliding network-wide with practice rows', () => {
    expect(opsOwnerLabel({ ownerOrgSlug: 'net-1', ownerName: 'Arrow', scope: 'network' })).toBe(
      'Network-wide',
    )
    expect(
      opsOwnerLabel({ ownerOrgSlug: 'prac-a', ownerName: 'Apex Hearing', scope: 'practice' }),
    ).toBe('Apex Hearing')
    expect(opsOwnerLabel({ ownerOrgSlug: 'prac-a', ownerName: 'Apex Hearing' })).toBe(
      'Apex Hearing',
    )

    expect(opsOwnerKey({ ownerOrgSlug: 'net-1', ownerName: 'Arrow', scope: 'network' })).toBe(
      OPS_OWNER_NETWORK_WIDE,
    )
    expect(
      opsOwnerKey({ ownerOrgSlug: 'prac-nw', ownerName: 'Network-wide', scope: 'practice' }),
    ).toBe('prac-nw')
  })

  it('orders Network-wide first, practices A-Z, hides slug normally, and appends slug only on exact label ties (Mr Wonderful P1)', () => {
    const options = buildOpsOwnerOptions([
      { ownerOrgSlug: 'prac-z', ownerName: 'Zenith Hearing', scope: 'practice' },
      { ownerOrgSlug: 'prac-b', ownerName: 'Summit Hearing', scope: 'practice' },
      { ownerOrgSlug: 'net-1', ownerName: 'Arrow Network', scope: 'network' },
      { ownerOrgSlug: 'prac-a', ownerName: 'Summit Hearing', scope: 'practice' },
      { ownerOrgSlug: 'prac-a', ownerName: 'Summit Hearing', scope: 'practice' },
      { ownerOrgSlug: 'prac-alpha', ownerName: 'Alpha Hearing', scope: 'practice' },
    ])

    expect(options).toEqual([
      { value: OPS_OWNER_NETWORK_WIDE, label: 'Network-wide' },
      { value: 'prac-alpha', label: 'Alpha Hearing' },
      { value: 'prac-a', label: 'Summit Hearing (prac-a)' },
      { value: 'prac-b', label: 'Summit Hearing (prac-b)' },
      { value: 'prac-z', label: 'Zenith Hearing' },
    ])
  })

  it('disambiguates a practice literally named "Network-wide" when network-wide rows are present', () => {
    const options = buildOpsOwnerOptions([
      { ownerOrgSlug: 'net-1', ownerName: 'Arrow', scope: 'network' },
      { ownerOrgSlug: 'prac-nw', ownerName: 'Network-wide', scope: 'practice' },
    ])

    expect(options).toEqual([
      { value: OPS_OWNER_NETWORK_WIDE, label: 'Network-wide' },
      { value: 'prac-nw', label: 'Network-wide (prac-nw)' },
    ])
    expect(new Set(options.map((o) => o.label)).size).toBe(2)
  })

  it('hides the filter for 0 or 1 distinct owner or scoped contexts, and shows for 2+ distinct owners', () => {
    const none = buildOpsOwnerOptions([])
    const singlePractice = buildOpsOwnerOptions([
      { ownerOrgSlug: 'prac-a', ownerName: 'Alpha', scope: 'practice' },
      { ownerOrgSlug: 'prac-a', ownerName: 'Alpha', scope: 'practice' },
    ])
    const networkOnly = buildOpsOwnerOptions([
      { ownerOrgSlug: 'net-1', ownerName: 'Arrow', scope: 'network' },
    ])
    const netPlusOne = buildOpsOwnerOptions([
      { ownerOrgSlug: 'net-1', ownerName: 'Arrow', scope: 'network' },
      { ownerOrgSlug: 'prac-a', ownerName: 'Alpha', scope: 'practice' },
    ])
    const twoSameName = buildOpsOwnerOptions([
      { ownerOrgSlug: 'prac-a', ownerName: 'Summit', scope: 'practice' },
      { ownerOrgSlug: 'prac-b', ownerName: 'Summit', scope: 'practice' },
    ])

    expect(shouldShowOpsOwnerFilter(none)).toBe(false)
    expect(shouldShowOpsOwnerFilter(singlePractice)).toBe(false)
    expect(shouldShowOpsOwnerFilter(networkOnly)).toBe(false)
    expect(shouldShowOpsOwnerFilter(netPlusOne)).toBe(true)
    expect(shouldShowOpsOwnerFilter(twoSameName)).toBe(true)
    expect(shouldShowOpsOwnerFilter(twoSameName, { practiceSlug: 'prac-a' })).toBe(false)
    expect(shouldShowOpsOwnerFilter(twoSameName, { locationSlug: 'loc-1' })).toBe(false)
    expect(shouldShowOpsOwnerFilter(twoSameName, { operatingUnitSlug: 'ou-1' })).toBe(false)
    expect(shouldShowOpsOwnerFilter(twoSameName, { tagSlug: 'tag-1' })).toBe(true)
  })

  it('matches rows strictly by key and resets selection when selected owner disappears from rows', () => {
    const netRow = { ownerOrgSlug: 'net-1', ownerName: 'Arrow', scope: 'network' }
    const pracRow = { ownerOrgSlug: 'net-1', ownerName: 'Arrow Practice', scope: 'practice' }
    const otherRow = { ownerOrgSlug: 'prac-b', ownerName: 'Beta', scope: 'practice' }

    expect(matchesOpsOwnerFilter(netRow, OPS_OWNER_ALL)).toBe(true)
    expect(matchesOpsOwnerFilter(netRow, OPS_OWNER_NETWORK_WIDE)).toBe(true)
    expect(matchesOpsOwnerFilter(pracRow, OPS_OWNER_NETWORK_WIDE)).toBe(false)
    expect(matchesOpsOwnerFilter(netRow, 'net-1')).toBe(false)
    expect(matchesOpsOwnerFilter(pracRow, 'net-1')).toBe(true)
    expect(matchesOpsOwnerFilter(otherRow, 'prac-b')).toBe(true)

    const opts = buildOpsOwnerOptions([pracRow, otherRow])
    expect(resolveEffectiveOwnerFilter(OPS_OWNER_ALL, opts)).toBe(OPS_OWNER_ALL)
    expect(resolveEffectiveOwnerFilter('prac-b', opts)).toBe('prac-b')
    expect(resolveEffectiveOwnerFilter('removed-prac', opts)).toBe(OPS_OWNER_ALL)
  })
})
