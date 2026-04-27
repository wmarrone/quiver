import { describe, expect, it } from 'vitest'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import type { DataSource } from 'typeorm'
import type { Principal } from '../../types/principal'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const owner = RELATIONSHIP_CONTEXT_BY_KEY.get('owner')!.code
const platformType = ORG_TYPE_BY_KEY.get('platform')!.code

function chainDs(orgs: Org[], rels: OrgRelationship[]): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === Org) {
        return {
          findOne: async (opts: { where: Record<string, unknown> }) => {
            const w = (opts as { where: { slug?: string; id?: number } }).where
            if (typeof w.id === 'number') {
              return orgs.find((o) => o.id === w.id && o.deactivatedAt == null) ?? null
            }
            if (typeof w.slug === 'string') {
              return orgs.find((o) => o.slug === w.slug && o.deactivatedAt == null) ?? null
            }
            return null
          },
        }
      }
      if (e === OrgRelationship) {
        return {
          find: async (args: { where: Array<Record<string, unknown>> }) => {
            const w = args.where
            if (!Array.isArray(w)) {
              return [] as OrgRelationship[]
            }
            const matchesCond = (rel: OrgRelationship, cond: Record<string, unknown>): boolean => {
              const s = cond['sourceOrgId'] as number | undefined
              const t = cond['targetOrgId'] as number | undefined
              if (s !== undefined && t !== undefined) {
                return (
                  (rel.sourceOrgId === s && rel.targetOrgId === t) ||
                  (rel.sourceOrgId === t && rel.targetOrgId === s)
                )
              }
              if (s !== undefined && t === undefined) {
                return rel.sourceOrgId === s
              }
              if (t !== undefined && s === undefined) {
                return rel.targetOrgId === t
              }
              return false
            }
            const seen = new Set<number>()
            const out: OrgRelationship[] = []
            for (const rel of rels) {
              for (const cond of w) {
                if (matchesCond(rel, cond) && !seen.has(rel.id)) {
                  seen.add(rel.id)
                  out.push(rel)
                }
              }
            }
            return out
          },
        }
      }
      return {}
    },
  } as unknown as DataSource
}

function makePrincipal(
  partial: Partial<Principal> & Pick<Principal, 'userId' | 'orgId'>,
): Principal {
  return {
    orgSlug: 'home',
    isAdmin: false,
    orgType: 2,
    effectiveOrgId: partial.orgId,
    effectiveOrgSlug: 'home',
    effectiveOrgType: 2,
    isCrossOrg: false,
    ...partial,
  }
}

describe('createOrgContextMiddleware', () => {
  it('no header: leaves principal unchanged', async () => {
    const orgA = new Org()
    orgA.id = 1
    orgA.slug = 'a'
    orgA.type = 2
    orgA.deactivatedAt = null
    const p = makePrincipal({ userId: 1, orgId: 1, orgSlug: 'a', isAdmin: true, orgType: 2 })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'a'
    p.effectiveOrgType = 2
    const m = createOrgContextMiddleware(chainDs([orgA], []) as any)
    const req = { principal: p, headers: {} } as any
    let nexted = false
    await m(req, { status: () => req, type: () => req, json: () => req } as any, () => {
      nexted = true
    })
    expect(nexted).toBe(true)
    expect(p.isCrossOrg).toBe(false)
  })

  it('allowed org slug: swaps effective org', async () => {
    const a = new Org()
    a.id = 1
    a.slug = 'home'
    a.type = 2
    a.deactivatedAt = null
    const b = new Org()
    b.id = 2
    b.slug = 'other'
    b.type = 3
    b.deactivatedAt = null
    const rel = new OrgRelationship()
    rel.id = 1
    rel.sourceOrgId = 1
    rel.targetOrgId = 2
    rel.context = owner
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    const ds = chainDs([a, b], [rel]) as any
    const p = makePrincipal({ userId: 9, orgId: 1, orgSlug: 'home', isAdmin: true, orgType: 2 })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'home'
    p.effectiveOrgType = 2
    const m = createOrgContextMiddleware(ds)
    const req = { principal: p, headers: { 'x-org-context': 'other' }, audit: null } as any
    const out: { status?: number; body?: unknown } = {}
    const r = {
      status: (n: number) => {
        out.status = n
        return r
      },
      type: () => r,
      json: (b: unknown) => {
        out.body = b
        return r
      },
    } as any
    let nexted = false
    await m(req, r, () => {
      nexted = true
    })
    expect(nexted).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
    expect(p.effectiveOrgSlug).toBe('other')
    expect(p.isCrossOrg).toBe(true)
  })

  it('disallowed: 403 when no graph path', async () => {
    const a = new Org()
    a.id = 1
    a.slug = 'a'
    a.type = 2
    a.deactivatedAt = null
    const b = new Org()
    b.id = 2
    b.slug = 'b'
    b.type = 3
    b.deactivatedAt = null
    const p = makePrincipal({ userId: 1, orgId: 1, orgSlug: 'a' })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'a'
    p.effectiveOrgType = 2
    const m = createOrgContextMiddleware(chainDs([a, b], []))
    const logCalls: unknown[] = []
    const audit = {
      log: async (e: unknown) => {
        logCalls.push(e)
      },
    }
    const req = {
      principal: p,
      headers: { 'x-org-context': 'b' },
      audit,
      ip: '1.1.1.1',
    } as any
    const out: { status?: number; body?: unknown } = {}
    const r = {
      status: (n: number) => {
        out.status = n
        return r
      },
      type: () => r,
      json: (b: unknown) => {
        out.body = b
        return r
      },
    } as any
    await m(req, r, () => {})
    expect(out.status).toBe(403)
    expect((out.body as { type: string })?.type).toContain('cross-org-denied')
    expect((logCalls[0] as { action: string; details: { requestedOrgSlug: string } })?.action).toBe(
      'CROSS_ORG_DENIED',
    )
  })

  it('unknown org slug: 403 + ACCESS_DENIED audit (org_context_target)', async () => {
    const a = new Org()
    a.id = 1
    a.slug = 'a'
    a.type = 2
    a.deactivatedAt = null
    const p = makePrincipal({ userId: 1, orgId: 1, orgSlug: 'a' })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'a'
    p.effectiveOrgType = 2
    const m = createOrgContextMiddleware(chainDs([a], []))
    const logCalls: unknown[] = []
    const audit = {
      log: async (e: unknown) => {
        logCalls.push(e)
      },
    }
    const req = {
      principal: p,
      headers: { 'x-org-context': 'no-such-org' },
      audit,
      ip: '1.1.1.1',
    } as any
    const out: { status?: number; body?: unknown } = {}
    const r = {
      status: (n: number) => {
        out.status = n
        return r
      },
      type: () => r,
      json: (b: unknown) => {
        out.body = b
        return r
      },
    } as any
    await m(req, r, () => {})
    expect(out.status).toBe(403)
    expect((logCalls[0] as { action: string; details: { reason: string } })?.action).toBe(
      'ACCESS_DENIED',
    )
    expect((logCalls[0] as { details: { reason: string } })?.details?.reason).toBe(
      'org_context_target',
    )
  })

  it('platform admin can switch to any org', async () => {
    const a = new Org()
    a.id = 1
    a.slug = 'pa'
    a.type = platformType
    a.deactivatedAt = null
    const b = new Org()
    b.id = 2
    b.slug = 'far'
    b.type = 2
    b.deactivatedAt = null
    const p = makePrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'pa',
      isAdmin: true,
      orgType: platformType,
    })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'pa'
    p.effectiveOrgType = platformType
    const m = createOrgContextMiddleware(chainDs([a, b], []))
    const req = { principal: p, headers: { 'x-org-context': 'far' } } as any
    let nexted = false
    await m(req, { status: () => req, type: () => req, json: () => req } as any, () => {
      nexted = true
    })
    expect(nexted).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
  })
})
