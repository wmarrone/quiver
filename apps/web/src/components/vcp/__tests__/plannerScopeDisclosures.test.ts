import { describe, expect, it } from 'vitest'
import { plannerScopeDisclosures } from '@/components/vcp/VcpPlannerView'

describe('plannerScopeDisclosures', () => {
  it('returns nothing until the secondary scope selection is ready', () => {
    expect(
      plannerScopeDisclosures({
        scopeKind: 'tag',
        scopeReady: false,
        excludesUnattributed: true,
      }),
    ).toEqual([])
  })

  it('discloses that tag rollups do not reconcile to the practice total', () => {
    expect(
      plannerScopeDisclosures({
        scopeKind: 'tag',
        scopeReady: true,
        excludesUnattributed: true,
      }),
    ).toEqual([
      'Tag rollups may overlap and do not reconcile to the practice total.',
      'Unattributed activity is excluded from this rollup.',
    ])
  })

  it('does not imply a reconciling rollup for operating-unit scope', () => {
    expect(
      plannerScopeDisclosures({
        scopeKind: 'operating_unit',
        scopeReady: true,
        excludesUnattributed: true,
      }),
    ).toEqual(['Unattributed activity is excluded from this rollup.'])
  })

  it('is silent for practice scope', () => {
    expect(
      plannerScopeDisclosures({
        scopeKind: 'practice',
        scopeReady: true,
        excludesUnattributed: false,
      }),
    ).toEqual([])
  })
})
