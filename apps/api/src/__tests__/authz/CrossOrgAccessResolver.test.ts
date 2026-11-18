import { describe, expect, it, beforeEach, vi } from 'vitest'
import { CrossOrgAccessResolver } from '../../services/authz/CrossOrgAccessResolver'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import type { DataSource } from 'typeorm'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

let relationshipFinds = 0

function toRel(r: {
  id: number
  source: number
  target: number
  context: number
  isHipaaBa: boolean
}): OrgRelationship {
  const rel = new OrgRelationship()
  rel.id = r.id
  rel.sourceOrgId = r.source
  rel.targetOrgId = r.target
  rel.context = r.context
  rel.isHipaaBa = r.isHipaaBa
  rel.deactivatedAt = null
  return rel
}

const RELATIONSHIP_FIND_BUDGET = 200

function makeDataSource(
  overrides: {
    orgs: Partial<Record<number, { slug: string; deactivated: boolean }>>
    rels: Array<{
      id: number
      source: number
      target: number
      context: number
      isHipaaBa: boolean
      deactivated: boolean
    }>
  },
  options?: { findBudget?: number },
): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === Org) {
        return {
          findOne: async (opts: { where: { id: number; deactivatedAt?: unknown } }) => {
            const id = (opts as { where: { id: number } }).where.id
            const m = overrides.orgs[id]
            if (m == null || m.deactivated) {
              return null
            }
            const o = new Org()
            o.id = id
            o.slug = m.slug
            o.deactivatedAt = null
            o.type = 0
            return o
          },
        }
      }
      if (e === OrgRelationship) {
        return {
          find: async (args: { where: Array<Record<string, unknown>> }) => {
            relationshipFinds += 1
            if (options?.findBudget != null && relationshipFinds > options.findBudget) {
              throw new Error(`relationship find budget exceeded (${options.findBudget})`)
            }
            const w = args.where
            if (!Array.isArray(w)) {
              return []
            }
            const matchesCond = (
              rel: (typeof overrides.rels)[number],
              cond: Record<string, unknown>,
            ): boolean => {
              const s = cond['sourceOrgId'] as number | undefined
              const t = cond['targetOrgId'] as number | undefined
              if (s !== undefined && t !== undefined) {
                return (
                  (rel.source === s && rel.target === t) || (rel.source === t && rel.target === s)
                )
              }
              if (s !== undefined && t === undefined) {
                return rel.source === s
              }
              if (t !== undefined && s === undefined) {
                return rel.target === t
              }
              return false
            }
            const seen = new Set<number>()
            const out: OrgRelationship[] = []
            for (const rel of overrides.rels) {
              if (rel.deactivated) {
                continue
              }
              for (const cond of w) {
                if (matchesCond(rel, cond) && !seen.has(rel.id)) {
                  seen.add(rel.id)
                  out.push(toRel(rel))
                }
              }
            }
            return out
          },
        }
      }
      return { find: async () => [] }
    },
  } as unknown as DataSource
}

describe('CrossOrgAccessResolver', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    relationshipFinds = 0
  })

  it('returns full for parent/child portfolio when source is admin', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'child', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false })
    expect(out).toEqual([
      {
        targetOrgId: 2,
        targetOrgSlug: 'child',
        accessLevel: 'full',
        relationshipContext: portfolio,
        canAccessPhi: true,
        stakeholderOnly: false,
      },
    ])
  })

  it('returns empty when no relationship', async () => {
    const ds = makeDataSource({ orgs: { 2: { slug: 'b', deactivated: false } }, rels: [] })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false })
    expect(out).toEqual([])
  })

  it('stakeholder gives read to target org', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'peer', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: stakeholder, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('read')
    expect(out[0]?.canAccessPhi).toBe(false)
    expect(out[0]?.stakeholderOnly).toBe(true)
  })

  it('stakeholder not reversible from target to source', async () => {
    const ds = makeDataSource({
      orgs: { 1: { slug: 'a', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: stakeholder, isHipaaBa: false, deactivated: false },
      ],
    })
    const r2 = new CrossOrgAccessResolver(ds)
    expect(await r2.resolveAccess(2, 1, { isAdmin: true, isPlatformAdmin: false })).toEqual([])
  })

  it('HIPAA BA caps hierarchical to restricted', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'c', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: true, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    expect(
      (await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false }))[0]?.accessLevel,
    ).toBe('restricted')
  })

  it('uses most permissive when multiple relationship rows connect the pair', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'c', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: true, deactivated: false },
        {
          id: 2,
          source: 1,
          target: 2,
          context: supportService,
          isHipaaBa: false,
          deactivated: false,
        },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const g = (await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false }))[0]
    expect(g?.accessLevel).toBe('full')
    expect(g?.canAccessPhi).toBe(true)
  })

  it('platform admin bypass: resolveAccess grants full', async () => {
    const ds = makeDataSource({ orgs: { 2: { slug: 'x', deactivated: false } }, rels: [] })
    const r = new CrossOrgAccessResolver(ds)
    const g = (await r.resolveAccess(1, 2, { isAdmin: false, isPlatformAdmin: true }))[0]
    expect(g?.accessLevel).toBe('full')
    expect(g?.canAccessPhi).toBe(true)
    expect(g?.stakeholderOnly).toBe(false)
  })

  it('resolves hierarchical grandchild via two portfolio hops', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'child', deactivated: false },
        3: { slug: 'grand', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 2, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('full')
    expect(out[0]?.targetOrgSlug).toBe('grand')
    expect(out[0]?.canAccessPhi).toBe(true)
  })

  it('stakeholder chain yields read and canAccessPhi false', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'net', deactivated: false },
        3: { slug: 'clinic', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: stakeholder, isHipaaBa: false, deactivated: false },
        { id: 2, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('read')
    expect(out[0]?.canAccessPhi).toBe(false)
    expect(out[0]?.stakeholderOnly).toBe(true)
  })

  it('OR canAccessPhi when tied rank: any path without stakeholder wins PHI', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'via', deactivated: false },
        3: { slug: 'goal', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: stakeholder, isHipaaBa: false, deactivated: false },
        { id: 2, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 3, source: 1, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('full')
    expect(out[0]?.canAccessPhi).toBe(true)
  })

  it('OR canAccessPhi when same-rank stakeholder and non-stakeholder paths share an intermediate org', async () => {
    // 1 -> stakeholder -> 2 (read, sh=true), 1 -> support_service (no admin) -> 2 (read, sh=false),
    // 2 -> portfolio -> 3 (target).
    // Original BFS would prune the second 1->2 because rank('read') >= rank('read').
    // Plan: bestCanAccessPhi must OR across all completed paths => true.
    const support = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'mid', deactivated: false },
        3: { slug: 'goal', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: stakeholder, isHipaaBa: false, deactivated: false },
        { id: 2, source: 1, target: 2, context: support, isHipaaBa: false, deactivated: false },
        { id: 3, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 3, { isAdmin: false, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('read')
    expect(out[0]?.canAccessPhi).toBe(true)
  })

  it('walks past first hop when all edges hierarchical', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'mid', deactivated: false },
        3: { slug: 'deep', deactivated: false },
      },
      rels: [
        {
          id: 1,
          source: 1,
          target: 2,
          context: supportService,
          isHipaaBa: false,
          deactivated: false,
        },
        { id: 2, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('full')
    expect(out[0]?.canAccessPhi).toBe(true)
  })

  it('grants nothing for a deactivated edge', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'child', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: true },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    expect(await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false })).toEqual([])
  })

  it('reopens an org when a later portfolio path is better than the stakeholder path', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'via', deactivated: false },
        3: { slug: 'mid', deactivated: false },
        4: { slug: 'goal', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 3, context: stakeholder, isHipaaBa: false, deactivated: false },
        { id: 2, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 3, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 4, source: 3, target: 4, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 4, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]).toMatchObject({
      accessLevel: 'full',
      canAccessPhi: true,
      stakeholderOnly: false,
    })
  })

  it('replaces a short HIPAA-BA path when a longer full path reaches the same org', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'via', deactivated: false },
        3: { slug: 'mid', deactivated: false },
        4: { slug: 'goal', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 3, context: portfolio, isHipaaBa: true, deactivated: false },
        { id: 2, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 3, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 4, source: 3, target: 4, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 4, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]).toMatchObject({
      accessLevel: 'full',
      canAccessPhi: true,
      stakeholderOnly: false,
    })
  })

  it('terminates a directed portfolio and stakeholder cycle with the reachable grants', async () => {
    const ds = makeDataSource(
      {
        orgs: {
          2: { slug: 'child', deactivated: false },
          3: { slug: 'grand', deactivated: false },
          4: { slug: 'sibling', deactivated: false },
          5: { slug: 'stake', deactivated: false },
          6: { slug: 'under-stake', deactivated: false },
          8: { slug: 'upstream', deactivated: false },
        },
        rels: [
          { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: false },
          { id: 2, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
          {
            id: 3,
            source: 3,
            target: 2,
            context: stakeholder,
            isHipaaBa: false,
            deactivated: false,
          },
          { id: 4, source: 2, target: 4, context: portfolio, isHipaaBa: false, deactivated: false },
          {
            id: 5,
            source: 3,
            target: 5,
            context: stakeholder,
            isHipaaBa: false,
            deactivated: false,
          },
          { id: 6, source: 5, target: 6, context: portfolio, isHipaaBa: false, deactivated: false },
          { id: 7, source: 8, target: 1, context: portfolio, isHipaaBa: false, deactivated: false },
        ],
      },
      { findBudget: RELATIONSHIP_FIND_BUDGET },
    )
    const r = new CrossOrgAccessResolver(ds)
    const admin = { isAdmin: true, isPlatformAdmin: false }
    const grant = async (target: number) => (await r.resolveAccess(1, target, admin))[0]

    const child = await grant(2)
    const grand = await grant(3)
    const sibling = await grant(4)
    expect(child).toMatchObject({
      accessLevel: 'full',
      canAccessPhi: true,
      stakeholderOnly: false,
    })
    expect(grand).toMatchObject({
      accessLevel: 'full',
      canAccessPhi: true,
      stakeholderOnly: false,
    })
    expect(sibling).toMatchObject({
      accessLevel: 'full',
      canAccessPhi: true,
      stakeholderOnly: false,
    })

    const stake = await grant(5)
    const underStake = await grant(6)
    expect(stake).toMatchObject({
      accessLevel: 'read',
      canAccessPhi: false,
      stakeholderOnly: true,
    })
    expect(underStake).toMatchObject({
      accessLevel: 'read',
      canAccessPhi: false,
      stakeholderOnly: true,
    })
    expect(await r.resolveAccess(1, 8, admin)).toEqual([])

    expect(relationshipFinds).toBe(24)
  })

  it('grants nothing when the only path walks through a deactivated org', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'mid', deactivated: true },
        3: { slug: 'grand', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: portfolio, isHipaaBa: false, deactivated: false },
        { id: 2, source: 2, target: 3, context: portfolio, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    expect(await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })).toEqual([])
  })
})
