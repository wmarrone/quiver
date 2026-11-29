import { filterGraphData } from '@quiver/core-ui/components/org-network-graph'
import { describe, expect, it } from 'vitest'

const org = (id: number, slug: string) => ({
  id,
  slug,
  name: slug,
  type: 1,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '',
  updatedAt: '',
})

describe('filterGraphData', () => {
  it('keeps orgs without relationships (whole-network orphans)', () => {
    const orgs = [org(1, 'a'), org(2, 'b'), org(3, 'c')]
    const relationships = [
      {
        id: 1,
        slug: 'r1',
        sourceOrgId: 1,
        sourceOrgSlug: 'a',
        targetOrgId: 2,
        targetOrgSlug: 'b',
        context: 0,
        isHipaaBa: false,
        metadata: null,
        deactivatedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ]
    const result = filterGraphData(orgs, relationships, {
      contexts: ['portfolio'],
      hideDeactivated: true,
      hipaaBaOnly: false,
    })
    expect(result.orgs).toHaveLength(3)
    expect(result.relationships).toHaveLength(1)
  })
})
