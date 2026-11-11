import { describe, expect, it } from 'vitest'
import {
  buildOrgScopeTree,
  locationNodeId,
  networkNodeId,
  operatingUnitNodeId,
  parseOrgScopeNodeList,
  practiceNodeId,
  unattributedNodeId,
} from '../buildOrgScopeTree'

describe('buildOrgScopeTree', () => {
  it('hangs a location on its leaf operating unit and an unknown unit on the practice', () => {
    const nodes = buildOrgScopeTree({
      root: { id: 'root', kind: 'root', name: 'Hold', slug: 'hold', orgId: 9 },
      practices: [{ orgId: 1, slug: 'north', name: 'North', parentOrgId: null }],
      operatingUnits: [{ id: 7, slug: 'downtown', name: 'Downtown', orgId: 1 }],
      locations: [
        { id: 5, slug: 'main', name: 'Main', orgId: 1, operatingUnitId: 7 },
        { id: 6, slug: 'orphan', name: 'Orphan', orgId: 1, operatingUnitId: 999, inactive: true },
      ],
    })
    expect(nodes.find((node) => node.id === locationNodeId('main'))?.parentId).toBe(
      operatingUnitNodeId('downtown'),
    )
    expect(nodes.find((node) => node.id === locationNodeId('orphan'))).toMatchObject({
      parentId: practiceNodeId('north'),
      inactive: true,
    })
    expect(nodes.find((node) => node.id === operatingUnitNodeId('downtown'))?.parentId).toBe(
      practiceNodeId('north'),
    )
  })

  it('nests a network under its parent and leaves a missing parent on the root', () => {
    const nodes = buildOrgScopeTree({
      root: { id: 'root', kind: 'root', name: 'Hold', slug: 'hold', orgId: 9 },
      networks: [
        { orgId: 10, slug: 'region', name: 'Region', parentOrgId: null },
        { orgId: 11, slug: 'deeper', name: 'Deeper', parentOrgId: 10 },
      ],
      practices: [{ orgId: 2, slug: 'south', name: 'South', parentOrgId: 11 }],
    })
    expect(nodes.find((node) => node.id === networkNodeId('deeper'))?.parentId).toBe(
      networkNodeId('region'),
    )
    expect(nodes.find((node) => node.id === practiceNodeId('south'))?.parentId).toBe(
      networkNodeId('deeper'),
    )
    expect(nodes.find((node) => node.id === networkNodeId('region'))?.parentId).toBe('root')
  })

  it('omits an operating unit that has no locations and adds unattributed under the practice', () => {
    const nodes = buildOrgScopeTree({
      root: {
        id: practiceNodeId('north'),
        kind: 'practice',
        name: 'North',
        slug: 'north',
        orgId: 1,
      },
      practices: [{ orgId: 1, slug: 'north', name: 'North', parentOrgId: null }],
      operatingUnits: [{ id: 7, slug: 'empty', name: 'Empty', orgId: 1 }],
      unattributedPracticeSlugs: ['north'],
    })
    expect(nodes.some((node) => node.kind === 'operating_unit')).toBe(false)
    expect(nodes.find((node) => node.id === unattributedNodeId('north'))).toMatchObject({
      parentId: practiceNodeId('north'),
      locationId: 0,
      orgId: 1,
    })
  })

  it('builds a granted-location tree with no practices', () => {
    const nodes = buildOrgScopeTree({
      root: { id: 'root', kind: 'root', name: 'Ignored', slug: 'hold', orgId: 9 },
      practices: [{ orgId: 1, slug: 'north', name: 'North', parentOrgId: null }],
      grantedLocations: [{ id: 5, slug: 'main', name: 'Main', orgId: 1, operatingUnitId: null }],
    })
    expect(nodes.map((node) => node.id)).toEqual(['granted', locationNodeId('main')])
    expect(nodes[1]?.parentId).toBe('granted')
  })
})

describe('parseOrgScopeNodeList', () => {
  it('rejects an unknown kind, a blank list, and a list past the cap', () => {
    expect(parseOrgScopeNodeList('root,practice:north')).toEqual(['root', 'practice:north'])
    expect(parseOrgScopeNodeList('organization:hold')).toBeNull()
    expect(parseOrgScopeNodeList('practice:North')).toBeNull()
    expect(parseOrgScopeNodeList('')).toBeNull()
    expect(parseOrgScopeNodeList(Array.from({ length: 41 }, () => 'root').join(','))).toBeNull()
  })
})
