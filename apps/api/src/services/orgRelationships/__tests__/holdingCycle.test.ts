import { describe, expect, it } from 'vitest'
import { FindOperator, type DataSource } from 'typeorm'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import { holdingCycleWouldExist } from '../holdingCycle'

function isNullOperator(value: unknown): boolean {
  return value instanceof FindOperator && value.type === 'isNull'
}

type Edge = {
  sourceOrgId: number
  targetOrgId: number
  deactivatedAt: Date | null
}

function makeDataSource(edges: Edge[], deactivatedOrgIds: number[]): DataSource {
  return {
    getRepository: (entity: object) => {
      if (entity === OrgRelationship) {
        return {
          find: async () =>
            edges
              .filter((e) => e.deactivatedAt == null)
              .map((e) => ({ sourceOrgId: e.sourceOrgId, targetOrgId: e.targetOrgId })),
        }
      }
      if (entity === Org) {
        return {
          find: async (opts: { where: Array<{ id: number; deactivatedAt?: unknown }> }) =>
            opts.where
              .filter(
                (clause) =>
                  !(isNullOperator(clause.deactivatedAt) && deactivatedOrgIds.includes(clause.id)),
              )
              .map((clause) => {
                const org = new Org()
                org.id = clause.id
                org.deactivatedAt = deactivatedOrgIds.includes(clause.id) ? new Date() : null
                return org
              }),
        }
      }
      throw new Error('unexpected repository')
    },
  } as unknown as DataSource
}

describe('holdingCycleWouldExist', () => {
  const chain: Edge[] = [
    { sourceOrgId: 1, targetOrgId: 2, deactivatedAt: null },
    { sourceOrgId: 2, targetOrgId: 3, deactivatedAt: null },
  ]

  it('still detects a cycle through active orgs', async () => {
    const ds = makeDataSource(chain, [])
    await expect(holdingCycleWouldExist(ds, 3, 1)).resolves.toBe(true)
  })

  it('ignores a deactivated holding edge', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 1, targetOrgId: 2, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 3, deactivatedAt: new Date() },
      ],
      [],
    )
    await expect(holdingCycleWouldExist(ds, 3, 1)).resolves.toBe(false)
  })

  it('ignores an active holding edge through a deactivated org', async () => {
    const ds = makeDataSource(chain, [2])
    await expect(holdingCycleWouldExist(ds, 3, 1)).resolves.toBe(false)
  })
})
