import { describe, expect, it, beforeEach, vi } from 'vitest'
import { CrossOrgAccessResolver } from '../../services/authz/CrossOrgAccessResolver'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import type { DataSource } from 'typeorm'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const owner = RELATIONSHIP_CONTEXT_BY_KEY.get('owner')!.code
const partner = RELATIONSHIP_CONTEXT_BY_KEY.get('partner')!.code
const vendor = RELATIONSHIP_CONTEXT_BY_KEY.get('vendor')!.code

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

function makeDataSource(overrides: {
  orgs: Partial<Record<number, { slug: string; deactivated: boolean }>>
  rels: Array<{
    id: number
    source: number
    target: number
    context: number
    isHipaaBa: boolean
    deactivated: boolean
  }>
}): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === Org) {
        return {
          findOne: async (opts: { where: { id: number; deactivatedAt: unknown } }) => {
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
  })

  it('returns full for parent/child owner when source is admin', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'child', deactivated: false } },
      rels: [{ id: 1, source: 1, target: 2, context: owner, isHipaaBa: false, deactivated: false }],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false })
    expect(out).toEqual([
      { targetOrgId: 2, targetOrgSlug: 'child', accessLevel: 'full', relationshipContext: owner },
    ])
  })

  it('returns empty when no relationship', async () => {
    const ds = makeDataSource({ orgs: { 2: { slug: 'b', deactivated: false } }, rels: [] })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false })
    expect(out).toEqual([])
  })

  it('partner gives read to peer org', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'peer', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: partner, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 2, { isAdmin: false, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('read')
  })

  it('vendor gives read from source to target only', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'v', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: vendor, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    expect(
      (await r.resolveAccess(1, 2, { isAdmin: false, isPlatformAdmin: false }))[0]?.accessLevel,
    ).toBe('read')
    const dsRev = makeDataSource({
      orgs: { 1: { slug: 'a', deactivated: false } },
      rels: [
        { id: 1, source: 1, target: 2, context: vendor, isHipaaBa: false, deactivated: false },
      ],
    })
    const r2 = new CrossOrgAccessResolver(dsRev)
    expect(await r2.resolveAccess(2, 1, { isAdmin: true, isPlatformAdmin: false })).toEqual([])
  })

  it('HIPAA BA caps hierarchical to restricted', async () => {
    const ds = makeDataSource({
      orgs: { 2: { slug: 'c', deactivated: false } },
      rels: [{ id: 1, source: 1, target: 2, context: owner, isHipaaBa: true, deactivated: false }],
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
        { id: 1, source: 1, target: 2, context: owner, isHipaaBa: true, deactivated: false },
        { id: 2, source: 1, target: 2, context: partner, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const g = (await r.resolveAccess(1, 2, { isAdmin: true, isPlatformAdmin: false }))[0]
    expect(g?.accessLevel).toBe('read')
  })

  it('platform admin bypass: resolveAccess grants full', async () => {
    const ds = makeDataSource({ orgs: { 2: { slug: 'x', deactivated: false } }, rels: [] })
    const r = new CrossOrgAccessResolver(ds)
    const g = (await r.resolveAccess(1, 2, { isAdmin: false, isPlatformAdmin: true }))[0]
    expect(g?.accessLevel).toBe('full')
  })

  it('resolves hierarchical grandchild via two owner hops', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'child', deactivated: false },
        3: { slug: 'grand', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: owner, isHipaaBa: false, deactivated: false },
        { id: 2, source: 2, target: 3, context: owner, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    const out = await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })
    expect(out[0]?.accessLevel).toBe('full')
    expect(out[0]?.targetOrgSlug).toBe('grand')
  })

  it('does not walk past a partner edge to a hierarchical grandchild', async () => {
    const ds = makeDataSource({
      orgs: {
        2: { slug: 'peer', deactivated: false },
        3: { slug: 'deep', deactivated: false },
      },
      rels: [
        { id: 1, source: 1, target: 2, context: partner, isHipaaBa: false, deactivated: false },
        { id: 2, source: 2, target: 3, context: owner, isHipaaBa: false, deactivated: false },
      ],
    })
    const r = new CrossOrgAccessResolver(ds)
    expect(await r.resolveAccess(1, 3, { isAdmin: true, isPlatformAdmin: false })).toEqual([])
  })
})
