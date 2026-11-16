import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import { resolveMasterDataScopeOrgIds } from '../resolveMasterDataScope'

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

type RelRow = {
  sourceOrgId: number
  targetOrgId: number
  context: number
  deactivatedAt: Date | null
}

type OrgRow = {
  id: number
  isPracticeGroup: boolean
  deactivatedAt: Date | null
}

function makeDataSource(rels: RelRow[], orgs: OrgRow[]): DataSource {
  return {
    getRepository: (entity: object) => {
      if (entity === OrgRelationship) {
        return {
          find: async (opts: {
            where: { targetOrgId: number; context: number; deactivatedAt: unknown }
          }) => {
            const { targetOrgId, context } = opts.where
            return rels
              .filter(
                (r) =>
                  r.targetOrgId === targetOrgId && r.context === context && r.deactivatedAt == null,
              )
              .map((r) => {
                const rel = new OrgRelationship()
                rel.sourceOrgId = r.sourceOrgId
                rel.targetOrgId = r.targetOrgId
                rel.context = r.context
                rel.deactivatedAt = r.deactivatedAt
                return rel
              })
          },
        }
      }
      if (entity === Org) {
        return {
          findOne: async (opts: { where: { id: number } }) => {
            const row = orgs.find((o) => o.id === opts.where.id)
            if (row == null) return null
            const org = new Org()
            org.id = row.id
            org.isPracticeGroup = row.isPracticeGroup
            org.deactivatedAt = row.deactivatedAt
            return org
          },
          find: async (opts: { where: Array<{ id: number; deactivatedAt: unknown }> }) => {
            const ids = new Set(opts.where.map((w) => w.id))
            return orgs
              .filter((o) => ids.has(o.id) && o.deactivatedAt == null)
              .map((o) => {
                const org = new Org()
                org.id = o.id
                org.isPracticeGroup = o.isPracticeGroup
                org.deactivatedAt = o.deactivatedAt
                return org
              })
          },
        }
      }
      throw new Error(`unexpected repository: ${String(entity)}`)
    },
  } as unknown as DataSource
}

describe('resolveMasterDataScopeOrgIds', () => {
  it('returns only effectiveOrgId when there are no portfolio parents', async () => {
    const ds = makeDataSource([], [{ id: 10, isPracticeGroup: false, deactivatedAt: null }])
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10])
  })

  it('includes practice-group Network parent via active portfolio edge', async () => {
    const ds = makeDataSource(
      [
        {
          sourceOrgId: 1,
          targetOrgId: 10,
          context: portfolio,
          deactivatedAt: null,
        },
      ],
      [{ id: 1, isPracticeGroup: true, deactivatedAt: null }],
    )
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10, 1])
  })

  it('ignores portfolio parent that is not a practice group', async () => {
    const ds = makeDataSource(
      [
        {
          sourceOrgId: 1,
          targetOrgId: 10,
          context: portfolio,
          deactivatedAt: null,
        },
      ],
      [{ id: 1, isPracticeGroup: false, deactivatedAt: null }],
    )
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10])
  })

  it('ignores deactivated portfolio edges and deactivated parents', async () => {
    const ds = makeDataSource(
      [
        {
          sourceOrgId: 1,
          targetOrgId: 10,
          context: portfolio,
          deactivatedAt: new Date(),
        },
        {
          sourceOrgId: 2,
          targetOrgId: 10,
          context: portfolio,
          deactivatedAt: null,
        },
      ],
      [
        { id: 1, isPracticeGroup: true, deactivatedAt: null },
        { id: 2, isPracticeGroup: true, deactivatedAt: new Date() },
      ],
    )
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10])
  })

  it('does not walk to a practice-group parent when the effective org is deactivated', async () => {
    const ds = makeDataSource(
      [
        {
          sourceOrgId: 1,
          targetOrgId: 10,
          context: portfolio,
          deactivatedAt: null,
        },
      ],
      [
        { id: 10, isPracticeGroup: false, deactivatedAt: new Date() },
        { id: 1, isPracticeGroup: true, deactivatedAt: null },
      ],
    )
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10])
  })

  it('does not walk through a deactivated parent to an active practice-group ancestor', async () => {
    const ds = makeDataSource(
      [
        {
          sourceOrgId: 2,
          targetOrgId: 10,
          context: portfolio,
          deactivatedAt: null,
        },
        {
          sourceOrgId: 1,
          targetOrgId: 2,
          context: portfolio,
          deactivatedAt: null,
        },
      ],
      [
        { id: 10, isPracticeGroup: false, deactivatedAt: null },
        { id: 2, isPracticeGroup: true, deactivatedAt: new Date() },
        { id: 1, isPracticeGroup: true, deactivatedAt: null },
      ],
    )
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10])
  })

  it('ignores non-portfolio relationship contexts', async () => {
    const ds = makeDataSource(
      [
        {
          sourceOrgId: 1,
          targetOrgId: 10,
          context: supportService,
          deactivatedAt: null,
        },
      ],
      [{ id: 1, isPracticeGroup: true, deactivatedAt: null }],
    )
    await expect(resolveMasterDataScopeOrgIds(ds, 10)).resolves.toEqual([10])
  })
})
