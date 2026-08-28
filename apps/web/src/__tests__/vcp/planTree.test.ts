import { describe, expect, it } from 'vitest'
import { buildPlanTree } from '@/components/vcp/VcpPlanStructureTree'
import type { VcpPlanDetailResponse } from '@quiver/types'

function plan(partial: Partial<VcpPlanDetailResponse>): VcpPlanDetailResponse {
  return {
    slug: 'p1',
    name: 'Plan',
    status: 'draft',
    kind: 'calculator',
    startDate: null,
    endDate: null,
    projectionMonths: 36,
    publishedRevisionNumber: null,
    draftRevisionNumber: null,
    defaultModel: null,
    notes: null,
    groups: [],
    units: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  }
}

describe('buildPlanTree', () => {
  it('nests child groups and keeps their units visible', () => {
    const tree = buildPlanTree(
      plan({
        groups: [
          {
            slug: 'north',
            name: 'North',
            parentGroupSlug: null,
            sortOrder: 0,
            createdAt: '',
            updatedAt: '',
          },
          {
            slug: 'west',
            name: 'West',
            parentGroupSlug: 'north',
            sortOrder: 0,
            createdAt: '',
            updatedAt: '',
          },
        ],
        units: [
          {
            slug: 'u1',
            label: 'Main',
            groupSlug: 'west',
            targetOrgId: null,
            targetOrgSlug: null,
            targetOrgName: null,
            locationId: null,
            locationSlug: null,
            locationName: null,
            operatingUnitId: null,
            operatingUnitSlug: null,
            operatingUnitName: null,
            scopeKey: null,
            unattributed: false,
            model: { base: {} as never },
            sortOrder: 0,
            createdAt: '',
            updatedAt: '',
          },
        ],
      }),
    )

    expect(tree.rootUnits).toHaveLength(0)
    expect(tree.groups).toHaveLength(1)
    expect(tree.groups[0]!.slug).toBe('north')
    expect(tree.groups[0]!.children).toHaveLength(1)
    expect(tree.groups[0]!.children[0]!.slug).toBe('west')
    expect(tree.groups[0]!.children[0]!.units.map((u) => u.label)).toEqual(['Main'])
  })
})
