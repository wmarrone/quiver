import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import {
  resolveOpsContainmentGraph,
  resolveOpsScope,
  resolveOpsScopeOrgIds,
} from '../resolveOpsScope'

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const holding = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const network = ORG_TYPE_BY_KEY.get('network')!.code
const support = ORG_TYPE_BY_KEY.get('support_service')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ent = ORG_TYPE_BY_KEY.get('ent_practice')!.code

type RelRow = {
  sourceOrgId: number
  targetOrgId: number
  context: number
  deactivatedAt: Date | null
}

type OrgRow = {
  id: number
  slug: string
  name: string
  type: number
  deactivatedAt: Date | null
}

function makeDataSource(rels: RelRow[], orgs: OrgRow[]): DataSource {
  return {
    getRepository: (entity: object) => {
      if (entity === OrgRelationship) {
        return {
          find: async (opts: {
            where:
              | Array<{ sourceOrgId: number; context: number; deactivatedAt: unknown }>
              | { sourceOrgId: number; context: number; deactivatedAt: unknown }
          }) => {
            const wheres = Array.isArray(opts.where) ? opts.where : [opts.where]
            return rels
              .filter(
                (r) =>
                  r.deactivatedAt == null &&
                  wheres.some((w) => w.sourceOrgId === r.sourceOrgId && w.context === r.context),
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
          findOne: async (opts: { where: { id: number; deactivatedAt: unknown } }) => {
            const row = orgs.find((o) => o.id === opts.where.id && o.deactivatedAt == null)
            if (row == null) return null
            const org = new Org()
            org.id = row.id
            org.slug = row.slug
            org.name = row.name
            org.type = row.type
            org.deactivatedAt = row.deactivatedAt
            return org
          },
        }
      }
      throw new Error(`unexpected repository: ${String(entity)}`)
    },
  } as unknown as DataSource
}

describe('resolveOpsScope', () => {
  it('returns self-only scope for a practice with no children', async () => {
    const ds = makeDataSource(
      [],
      [{ id: 10, slug: 'prac-a', name: 'Practice A', type: aud, deactivatedAt: null }],
    )
    const r = await resolveOpsScope(ds, 10)
    expect(r).not.toBeNull()
    expect(r!.scopeOrgIds).toEqual([10])
    expect(r!.practices).toEqual([])
    expect(r!.canOwnNetworkScope).toBe(false)
    expect(r!.coverageNetworks).toEqual([])
    expect(r!.operationalScopeOrgCount).toBe(1)
  })

  it('collects portfolio practices under a network', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 1, targetOrgId: 10, context: portfolio, deactivatedAt: null },
        { sourceOrgId: 1, targetOrgId: 11, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 1, slug: 'net', name: 'Network', type: network, deactivatedAt: null },
        { id: 10, slug: 'a', name: 'Alpha', type: aud, deactivatedAt: null },
        { id: 11, slug: 'b', name: 'Beta', type: ent, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 1)
    expect(r!.canOwnNetworkScope).toBe(true)
    expect(r!.coverageNetworks).toEqual([])
    expect(r!.operationalScopeOrgCount).toBe(2)
    expect(r!.scopeOrgIds).toEqual([1, 10, 11])
    expect(r!.practices.map((p) => p.slug)).toEqual(['a', 'b'])
  })

  it('walks holding chains into nested networks then portfolio practices', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 1, targetOrgId: 2, context: holding, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 20, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 1, slug: 'national', name: 'National', type: network, deactivatedAt: null },
        { id: 2, slug: 'regional', name: 'Regional', type: network, deactivatedAt: null },
        { id: 20, slug: 'clinic', name: 'Clinic', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 1)
    expect(r!.practices.map((p) => p.id)).toEqual([20])
    expect(r!.scopeOrgIds).toEqual([1, 20])
    expect(r!.operationalScopeOrgCount).toBe(1)
  })

  it('does not follow Support Service edges from a Network (only Support Service orgs)', async () => {
    const ds = makeDataSource(
      [{ sourceOrgId: 1, targetOrgId: 10, context: supportService, deactivatedAt: null }],
      [
        { id: 1, slug: 'net', name: 'Network', type: network, deactivatedAt: null },
        { id: 10, slug: 'a', name: 'A', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 1)
    expect(r!.practices).toEqual([])
    expect(r!.coverageNetworks).toEqual([])
    expect(r!.operationalScopeOrgCount).toBe(0)
    expect(r!.scopeOrgIds).toEqual([1])
  })

  it('does not walk through a deactivated intermediate org', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 1, targetOrgId: 2, context: holding, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 20, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 1, slug: 'national', name: 'National', type: network, deactivatedAt: null },
        { id: 2, slug: 'regional', name: 'Regional', type: network, deactivatedAt: new Date() },
        { id: 20, slug: 'clinic', name: 'Clinic', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 1)
    expect(r!.practices).toEqual([])
    expect(r!.scopeOrgIds).toEqual([1])
  })

  it('ignores stakeholder edges and deactivated portfolio edges', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 1, targetOrgId: 10, context: stakeholder, deactivatedAt: null },
        { sourceOrgId: 1, targetOrgId: 11, context: portfolio, deactivatedAt: new Date() },
      ],
      [
        { id: 1, slug: 'net', name: 'Network', type: network, deactivatedAt: null },
        { id: 10, slug: 'a', name: 'A', type: aud, deactivatedAt: null },
        { id: 11, slug: 'b', name: 'B', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 1)
    expect(r!.practices).toEqual([])
    expect(r!.coverageNetworks).toEqual([])
    expect(r!.operationalScopeOrgCount).toBe(0)
    expect(r!.scopeOrgIds).toEqual([1])
  })

  it('collects a practice that is a direct Support Service target', async () => {
    const ds = makeDataSource(
      [{ sourceOrgId: 5, targetOrgId: 10, context: supportService, deactivatedAt: null }],
      [
        { id: 5, slug: 'facilities', name: 'Facilities Co', type: support, deactivatedAt: null },
        { id: 10, slug: 'clinic', name: 'Clinic', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 5)
    expect(r!.canOwnNetworkScope).toBe(false)
    expect(r!.coverageNetworks).toEqual([])
    expect(r!.operationalScopeOrgCount).toBe(1)
    expect(r!.practices.map((p) => p.id)).toEqual([10])
    expect(r!.scopeOrgIds).toEqual([5, 10])
  })

  it('walks Support Service → Network → portfolio/holding practices', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 5, targetOrgId: 1, context: supportService, deactivatedAt: null },
        { sourceOrgId: 1, targetOrgId: 2, context: holding, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 20, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 5, slug: 'facilities', name: 'Facilities Co', type: support, deactivatedAt: null },
        { id: 1, slug: 'national', name: 'National', type: network, deactivatedAt: null },
        { id: 2, slug: 'regional', name: 'Regional', type: network, deactivatedAt: null },
        { id: 20, slug: 'clinic', name: 'Clinic', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 5)
    expect(r!.canOwnNetworkScope).toBe(true)
    expect(r!.coverageNetworks.map((n) => n.id)).toEqual([1])
    expect(r!.practices.map((p) => p.id)).toEqual([20])
    expect(r!.scopeOrgIds).toEqual([5, 1, 20])
    expect(r!.operationalScopeOrgCount).toBe(1)
  })

  it('unions Support Service → Network practices with a direct extra practice', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 5, targetOrgId: 1, context: supportService, deactivatedAt: null },
        { sourceOrgId: 5, targetOrgId: 30, context: supportService, deactivatedAt: null },
        { sourceOrgId: 1, targetOrgId: 10, context: portfolio, deactivatedAt: null },
        { sourceOrgId: 1, targetOrgId: 11, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 5, slug: 'facilities', name: 'Facilities Co', type: support, deactivatedAt: null },
        { id: 1, slug: 'net', name: 'Network', type: network, deactivatedAt: null },
        { id: 10, slug: 'a', name: 'Alpha', type: aud, deactivatedAt: null },
        { id: 11, slug: 'b', name: 'Beta', type: ent, deactivatedAt: null },
        { id: 30, slug: 'carveout', name: 'Carve-out', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 5)
    expect(r!.canOwnNetworkScope).toBe(true)
    expect(r!.coverageNetworks.map((n) => n.id)).toEqual([1])
    expect(r!.practices.map((p) => p.slug)).toEqual(['a', 'b', 'carveout'])
    expect(r!.scopeOrgIds).toEqual([5, 1, 10, 11, 30])
    expect(r!.operationalScopeOrgCount).toBe(3)
  })

  it('excludes deactivated Support Service edges', async () => {
    const ds = makeDataSource(
      [{ sourceOrgId: 5, targetOrgId: 10, context: supportService, deactivatedAt: new Date() }],
      [
        { id: 5, slug: 'facilities', name: 'Facilities Co', type: support, deactivatedAt: null },
        { id: 10, slug: 'clinic', name: 'Clinic', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 5)
    expect(r!.practices).toEqual([])
    expect(r!.coverageNetworks).toEqual([])
    expect(r!.canOwnNetworkScope).toBe(false)
    expect(r!.operationalScopeOrgCount).toBe(0)
    expect(r!.scopeOrgIds).toEqual([5])
  })

  it('does not enable network-wide when covering multiple Networks', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 5, targetOrgId: 1, context: supportService, deactivatedAt: null },
        { sourceOrgId: 5, targetOrgId: 2, context: supportService, deactivatedAt: null },
        { sourceOrgId: 1, targetOrgId: 10, context: portfolio, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 20, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 5, slug: 'facilities', name: 'Facilities Co', type: support, deactivatedAt: null },
        { id: 1, slug: 'net-a', name: 'Network A', type: network, deactivatedAt: null },
        { id: 2, slug: 'net-b', name: 'Network B', type: network, deactivatedAt: null },
        { id: 10, slug: 'a', name: 'Alpha', type: aud, deactivatedAt: null },
        { id: 20, slug: 'b', name: 'Beta', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 5)
    expect(r!.canOwnNetworkScope).toBe(false)
    expect(r!.coverageNetworks.map((n) => n.id).sort()).toEqual([1, 2])
    expect(r!.practices.map((p) => p.id).sort()).toEqual([10, 20])
    expect(r!.scopeOrgIds).toEqual([5, 1, 2, 10, 20])
  })

  it('returns null when effective org is missing', async () => {
    const ds = makeDataSource([], [])
    await expect(resolveOpsScope(ds, 99)).resolves.toBeNull()
  })

  it('resolveOpsScopeOrgIds falls back to [effectiveOrgId] when org missing', async () => {
    const ds = makeDataSource([], [])
    await expect(resolveOpsScopeOrgIds(ds, 99)).resolves.toEqual([99])
  })

  it('does not revisit orgs (cycle safety)', async () => {
    const ds = makeDataSource(
      [
        { sourceOrgId: 1, targetOrgId: 2, context: holding, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 1, context: holding, deactivatedAt: null },
        { sourceOrgId: 2, targetOrgId: 20, context: portfolio, deactivatedAt: null },
      ],
      [
        { id: 1, slug: 'a', name: 'A', type: network, deactivatedAt: null },
        { id: 2, slug: 'b', name: 'B', type: network, deactivatedAt: null },
        { id: 20, slug: 'clinic', name: 'Clinic', type: aud, deactivatedAt: null },
      ],
    )
    const r = await resolveOpsScope(ds, 1)
    expect(r!.practices.map((p) => p.id)).toEqual([20])
  })

  it('includes a practice past five hops and a support-service coverage practice, and excludes a stakeholder', async () => {
    const orgs: OrgRow[] = [
      { id: 1, slug: 'root', name: 'Root', type: network, deactivatedAt: null },
      { id: 50, slug: 'support', name: 'Support', type: support, deactivatedAt: null },
      { id: 60, slug: 'covered-net', name: 'Covered', type: network, deactivatedAt: null },
      { id: 61, slug: 'covered', name: 'Covered practice', type: aud, deactivatedAt: null },
      { id: 70, slug: 'stakeholder-practice', name: 'Stakeholder', type: ent, deactivatedAt: null },
    ]
    const rels: RelRow[] = [
      { sourceOrgId: 50, targetOrgId: 60, context: supportService, deactivatedAt: null },
      { sourceOrgId: 60, targetOrgId: 61, context: portfolio, deactivatedAt: null },
      { sourceOrgId: 1, targetOrgId: 70, context: stakeholder, deactivatedAt: null },
    ]
    let previous = 1
    for (let hop = 1; hop <= 6; hop += 1) {
      const id = 10 + hop
      orgs.push({
        id,
        slug: `hop-${hop}`,
        name: `Hop ${hop}`,
        type: hop === 6 ? aud : network,
        deactivatedAt: null,
      })
      rels.push({
        sourceOrgId: previous,
        targetOrgId: id,
        context: hop === 6 ? portfolio : holding,
        deactivatedAt: null,
      })
      previous = id
    }
    const networkScope = await resolveOpsScope(makeDataSource(rels, orgs), 1)
    expect(networkScope!.practices.map((practice) => practice.id)).toContain(16)
    expect(networkScope!.practices.map((practice) => practice.id)).not.toContain(70)
    const containment = await resolveOpsContainmentGraph(makeDataSource(rels, orgs), 1)
    expect(containment.practices.map((practice) => practice.id)).toContain(16)

    let covered = 60
    for (let hop = 1; hop <= 5; hop += 1) {
      const id = 80 + hop
      orgs.push({
        id,
        slug: `covered-hop-${hop}`,
        name: `Covered hop ${hop}`,
        type: hop === 5 ? aud : network,
        deactivatedAt: null,
      })
      rels.push({
        sourceOrgId: covered,
        targetOrgId: id,
        context: hop === 5 ? portfolio : holding,
        deactivatedAt: null,
      })
      covered = id
    }
    const coverage = await resolveOpsScope(makeDataSource(rels, orgs), 50)
    expect(coverage!.practices.map((practice) => practice.id)).toContain(61)
    expect(coverage!.practices.map((practice) => practice.id)).toContain(85)
    expect(coverage!.practices.map((practice) => practice.id)).not.toContain(70)
  })
})
