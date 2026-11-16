import { describe, expect, it } from 'vitest'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import { pruneGroupMembershipsReachedThrough } from '../groupMembershipCascade'

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
/** A missing visited set would cycle. Past this many finds the mock throws. */
const RELATIONSHIP_FIND_BUDGET = 40

type Edge = { source: number; target: number; context: number }

function mockDb(groups: Set<number>, edges: Edge[], known: Set<number>) {
  let relationshipFinds = 0
  const unitLookups: number[] = []
  const db = {
    getRepository: (entity: object) => {
      if (entity === OrgRelationship) {
        return {
          find: async (args: { where: Array<{ targetOrgId?: number; context?: number }> }) => {
            relationshipFinds += 1
            if (relationshipFinds > RELATIONSHIP_FIND_BUDGET) {
              throw new Error(`relationship find budget exceeded (${RELATIONSHIP_FIND_BUDGET})`)
            }
            return edges
              .filter((edge) =>
                args.where.some(
                  (cond) => cond.targetOrgId === edge.target && cond.context === edge.context,
                ),
              )
              .map((edge) => ({ sourceOrgId: edge.source }))
          },
        }
      }
      if (entity === Org) {
        return {
          findOne: async (args: { where: { id: number } }) => {
            const id = args.where.id
            if (!known.has(id)) return null
            return { id, isPracticeGroup: groups.has(id) }
          },
        }
      }
      if (entity === OperatingUnit) {
        return {
          find: async (args: { where: { orgId: number } }) => {
            unitLookups.push(args.where.orgId)
            return []
          },
        }
      }
      throw new Error('unexpected repository')
    },
  }
  return {
    db: db as unknown as DataSource,
    unitLookups,
    finds: () => relationshipFinds,
  }
}

describe('upstream practice-group walk', () => {
  it('reaches a practice group eight hops up', async () => {
    const start = 100
    const ancestors = [101, 102, 103, 104, 105, 106, 107, 108]
    const edges: Edge[] = []
    let previous = start
    for (const id of ancestors) {
      edges.push({ source: id, target: previous, context: portfolio })
      previous = id
    }
    const { db, unitLookups, finds } = mockDb(new Set(ancestors), edges, new Set(ancestors))

    const counts = await pruneGroupMembershipsReachedThrough(db, start, { includeSelf: false })

    expect(counts).toEqual({ removedUnits: 0, removedLocations: 0 })
    expect(unitLookups).toEqual(ancestors)
    expect(finds()).toBe(1 + ancestors.length)
  })

  it('stops when a portfolio edge cycles between practice groups', async () => {
    const edges: Edge[] = [
      { source: 2, target: 1, context: portfolio },
      { source: 3, target: 2, context: portfolio },
      { source: 2, target: 3, context: portfolio },
    ]
    const { db, unitLookups, finds } = mockDb(new Set([2, 3]), edges, new Set([1, 2, 3]))

    await pruneGroupMembershipsReachedThrough(db, 1, { includeSelf: false })

    expect(unitLookups).toEqual([2, 3])
    expect(finds()).toBe(3)
  })
})
