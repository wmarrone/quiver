import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { descendantPracticeIds } from '../descendantPractices'
import { readKpiHistory } from '../kpiHistoryReadService'
import {
  normalizeSelection,
  resolveKpiHistorySelection,
  unionSlices,
  type KpiCatalogNode,
  type KpiHistoryCatalog,
} from '../kpiHistoryTree'

function node(
  partial: Partial<KpiCatalogNode> & Pick<KpiCatalogNode, 'id' | 'slices'>,
): KpiCatalogNode {
  return {
    scopeKind: 'practice',
    slug: partial.id,
    label: partial.id,
    parentId: null,
    inactive: false,
    childIds: [],
    ...partial,
  }
}

function catalog(nodes: KpiCatalogNode[], defaultSelection: string[]): KpiHistoryCatalog {
  return {
    nodes: nodes.map((row) => ({
      id: row.id,
      kind: 'practice',
      name: row.label,
      slug: row.slug,
      parentId: row.parentId,
      inactive: false,
    })),
    defaultSelection,
    byId: new Map(nodes.map((row) => [row.id, row])),
  }
}

describe('KPI history selection', () => {
  it('counts an ancestor and its descendant once, and sums a practice with another practice location', () => {
    const practice = node({
      id: 'practice:a',
      parentId: 'root',
      slices: [{ orgId: 1, locationId: -1 }],
      childIds: ['loc:a'],
    })
    const location = node({
      id: 'loc:a',
      scopeKind: 'location',
      parentId: 'practice:a',
      slices: [{ orgId: 1, locationId: 8 }],
    })
    const other = node({
      id: 'practice:b',
      parentId: 'root',
      slices: [{ orgId: 2, locationId: -1 }],
    })
    const otherLocation = node({
      id: 'loc:b',
      scopeKind: 'location',
      parentId: 'practice:b',
      slices: [{ orgId: 2, locationId: 9 }],
    })
    const root = node({
      id: 'root',
      scopeKind: 'organization',
      slices: [
        { orgId: 1, locationId: -1 },
        { orgId: 2, locationId: -1 },
      ],
      childIds: ['practice:a', 'practice:b'],
    })
    const tree = catalog([root, practice, location, other, otherLocation], ['root'])
    const parents = new Map([...tree.byId].map(([id, row]) => [id, row.parentId] as const))
    expect(normalizeSelection(['practice:a', 'loc:a'], parents)).toEqual(['practice:a'])
    const pooled = resolveKpiHistorySelection(tree, ['practice:a', 'loc:b'])
    expect(pooled.ok).toBe(true)
    if (!pooled.ok) return
    expect(unionSlices([practice, otherLocation])).toEqual([
      { orgId: 1, locationId: -1 },
      { orgId: 2, locationId: 9 },
    ])
    expect(pooled.scope.slices).toEqual([
      { orgId: 1, locationId: -1 },
      { orgId: 2, locationId: 9 },
    ])
    expect(pooled.parts.map((part) => part.nodeId)).toEqual(['practice:a', 'loc:a', 'loc:b'])
    const covered = resolveKpiHistorySelection(tree, ['practice:a', 'loc:a'])
    expect(covered.ok).toBe(true)
    if (!covered.ok) return
    expect(covered.scope.slices).toEqual([{ orgId: 1, locationId: -1 }])
    expect(covered.parts.map((part) => part.nodeId)).toEqual(['loc:a'])
  })

  it('lists every level under a selected network down to the locations, parents first', () => {
    const slice = (orgId: number, locationId: number) => [{ orgId, locationId }]
    const root = node({
      id: 'root',
      scopeKind: 'organization',
      slices: slice(1, -1),
      childIds: ['network:east', 'practice:c'],
    })
    const east = node({
      id: 'network:east',
      scopeKind: 'practiceGroup',
      parentId: 'root',
      slices: slice(1, -1),
      childIds: ['practice:a', 'network:deep'],
    })
    const practiceA = node({
      id: 'practice:a',
      parentId: 'network:east',
      slices: slice(1, -1),
      childIds: ['ou:one'],
    })
    const unit = node({
      id: 'ou:one',
      scopeKind: 'operatingUnit',
      parentId: 'practice:a',
      slices: slice(1, 7),
      childIds: ['loc:a'],
    })
    const location = node({
      id: 'loc:a',
      scopeKind: 'location',
      parentId: 'ou:one',
      slices: slice(1, 7),
    })
    const deep = node({
      id: 'network:deep',
      scopeKind: 'practiceGroup',
      parentId: 'network:east',
      slices: slice(2, -1),
      childIds: ['practice:b'],
    })
    const practiceB = node({
      id: 'practice:b',
      parentId: 'network:deep',
      slices: slice(2, -1),
    })
    const practiceC = node({ id: 'practice:c', parentId: 'root', slices: slice(3, -1) })
    const tree = catalog(
      [root, east, practiceA, unit, location, deep, practiceB, practiceC],
      ['root'],
    )
    const one = resolveKpiHistorySelection(tree, ['network:east'])
    expect(one.ok).toBe(true)
    if (!one.ok) return
    expect(one.parts.map((part) => part.nodeId)).toEqual([
      'practice:a',
      'ou:one',
      'loc:a',
      'network:deep',
      'practice:b',
    ])
    const many = resolveKpiHistorySelection(tree, ['network:deep', 'practice:c'])
    expect(many.ok).toBe(true)
    if (!many.ok) return
    expect(many.parts.map((part) => part.nodeId)).toEqual([
      'network:deep',
      'practice:b',
      'practice:c',
    ])
  })

  it('rejects a practice or the organization root for a unit-scoped catalog', () => {
    const granted = node({
      id: 'granted',
      scopeKind: 'grantedLocations',
      slices: [{ orgId: 1, locationId: 5 }],
      childIds: ['loc:main'],
    })
    const location = node({
      id: 'loc:main',
      scopeKind: 'location',
      parentId: 'granted',
      slices: [{ orgId: 1, locationId: 5 }],
    })
    const tree = catalog([granted, location], ['granted'])
    expect(resolveKpiHistorySelection(tree, ['practice:one'])).toEqual({
      ok: false,
      code: 'not_found',
    })
    expect(resolveKpiHistorySelection(tree, ['root'])).toEqual({ ok: false, code: 'not_found' })
    const yours = resolveKpiHistorySelection(tree, undefined)
    expect(yours.ok).toBe(true)
    if (!yours.ok) return
    expect(yours.scope.kind).toBe('grantedLocations')
    expect(yours.scope.slices).toEqual([{ orgId: 1, locationId: 5 }])
  })

  it('pools every practice under a nested network', () => {
    const childIds = new Map<number, number[]>([
      [10, [11]],
      [11, [2]],
      [1, []],
    ])
    const tree = {
      orgIds: [1, 2],
      parentByPracticeId: new Map<number, number | null>([
        [1, 10],
        [2, 11],
      ]),
      childIds,
    }
    expect(descendantPracticeIds(tree, 10)).toEqual([2])
    expect(descendantPracticeIds({ ...tree, childIds: new Map() }, 10)).toEqual([1])
  })
})

describe('KPI history slice reads', () => {
  it('uses one clause per org when the location sets differ', async () => {
    const find = vi.fn().mockResolvedValue([])
    const getMany = vi.fn().mockResolvedValue([])
    const builder = {
      where: () => builder,
      andWhere: () => builder,
      getMany,
    }
    const createQueryBuilder = vi.fn(() => builder)
    const dataSource = {
      getRepository: () => ({ find, createQueryBuilder }),
      query: vi.fn().mockResolvedValue([]),
    } as unknown as DataSource
    const body = await readKpiHistory(
      dataSource,
      {
        ok: true,
        kind: 'organization',
        nodeId: 'practice:a,loc:b',
        slug: null,
        label: '2 selected',
        practiceIds: [1, 2],
        locationIds: null,
        slices: [
          { orgId: 1, locationId: -1 },
          { orgId: 2, locationId: 9 },
        ],
      },
      { count: 1, includeCurrent: false, homeOrgId: 1, end: { year: 2026, month: 10 } },
    )
    expect(find).not.toHaveBeenCalled()
    expect(createQueryBuilder).toHaveBeenCalled()
    expect(body.scope.nodeId).toBe('practice:a,loc:b')
    expect(body.scope.notes).toEqual({ 'vcp.active-database': 'sum_of_locations' })
  })
})
