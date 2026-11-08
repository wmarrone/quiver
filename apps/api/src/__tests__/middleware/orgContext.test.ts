import type { Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import type { DataSource } from 'typeorm'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'

const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const stakeholder = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const platformType = ORG_TYPE_BY_KEY.get('platform')!.code

function chainDs(
  orgs: Org[],
  rels: OrgRelationship[],
  locations: Array<{ id: number; orgId: number; deactivatedAt: Date | null }> = [],
  units: Array<{ id: number; orgId: number; slug: string; deactivatedAt: Date | null }> = [],
): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === OperatingUnit) {
        return {
          find: async ({ where }: { where: { id?: unknown; orgId?: number } }) => {
            const ids =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : []
            return units.filter(
              (u) =>
                u.deactivatedAt == null &&
                (where.orgId == null || u.orgId === where.orgId) &&
                (ids.length === 0 || ids.includes(u.id)),
            )
          },
        }
      }
      if (e === Location) {
        return {
          find: async ({ where }: { where: { id?: unknown; orgId?: number } }) => {
            const ids =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : []
            return locations.filter(
              (l) =>
                l.deactivatedAt == null &&
                (where.orgId == null || l.orgId === where.orgId) &&
                (ids.length === 0 || ids.includes(l.id)),
            )
          },
        }
      }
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
          find: async (args: {
            where: Array<Record<string, unknown>> | Record<string, unknown>
          }) => {
            const w = Array.isArray(args.where) ? args.where : [args.where]
            const matchesCond = (rel: OrgRelationship, cond: Record<string, unknown>): boolean => {
              if (typeof cond['context'] === 'number' && rel.context !== cond['context']) {
                return false
              }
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
  return testPrincipal(partial)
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
    const m = createOrgContextMiddleware(chainDs([orgA], []) as unknown as DataSource)
    const req = { principal: p, headers: {} } as unknown as Request
    let nexted = false
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {
        nexted = true
      },
    )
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
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    const ds = chainDs([a, b], [rel]) as unknown as DataSource
    const p = makePrincipal({ userId: 9, orgId: 1, orgSlug: 'home', isAdmin: true, orgType: 2 })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'home'
    p.effectiveOrgType = 2
    const m = createOrgContextMiddleware(ds)
    const req = {
      principal: p,
      headers: { 'x-org-context': 'other' },
      audit: null,
    } as unknown as Request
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
    } as unknown as Response
    let nexted = false
    await m(req, r, () => {
      nexted = true
    })
    expect(nexted).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
    expect(p.effectiveOrgSlug).toBe('other')
    expect(p.isCrossOrg).toBe(true)
    expect(p.canAccessPhi).toBe(true)
    expect(p.nonclinicalScope).toEqual({ kind: 'unrestricted' })
  })

  it('X-Org-Context keeps a none home grant as none (no longer unrestricted)', async () => {
    const net = new Org()
    net.id = 1
    net.slug = 'net'
    net.type = ORG_TYPE_BY_KEY.get('network')!.code
    net.deactivatedAt = null
    const prac = new Org()
    prac.id = 2
    prac.slug = 'clinic'
    prac.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    prac.deactivatedAt = null
    const rel = new OrgRelationship()
    rel.id = 1
    rel.sourceOrgId = 1
    rel.targetOrgId = 2
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    const ds = chainDs([net, prac], [rel]) as unknown as DataSource
    const p = makePrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'net',
      isAdmin: true,
      orgType: net.type,
      nonclinicalScope: { kind: 'none' },
    })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'net'
    p.effectiveOrgType = net.type
    const m = createOrgContextMiddleware(ds)
    const req = {
      principal: p,
      headers: { 'x-org-context': 'clinic' },
      audit: null,
    } as unknown as Request
    let nexted = false
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {
        nexted = true
      },
    )
    expect(nexted).toBe(true)
    expect(p.isCrossOrg).toBe(true)
    expect(p.nonclinicalScope).toEqual({ kind: 'none' })
  })

  it('X-Org-Context from a regular Network user stays unrestricted inside the practice', async () => {
    const net = new Org()
    net.id = 1
    net.slug = 'net'
    net.type = ORG_TYPE_BY_KEY.get('network')!.code
    net.deactivatedAt = null
    const prac = new Org()
    prac.id = 2
    prac.slug = 'clinic'
    prac.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    prac.deactivatedAt = null
    const rel = new OrgRelationship()
    rel.id = 1
    rel.sourceOrgId = 1
    rel.targetOrgId = 2
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    const ds = chainDs([net, prac], [rel]) as unknown as DataSource
    const p = makePrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'net',
      isAdmin: true,
      orgType: net.type,
      nonclinicalScope: { kind: 'unrestricted' },
    })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'net'
    p.effectiveOrgType = net.type
    const m = createOrgContextMiddleware(ds)
    const req = {
      principal: p,
      headers: { 'x-org-context': 'clinic' },
      audit: null,
    } as unknown as Request
    let nexted = false
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {
        nexted = true
      },
    )
    expect(nexted).toBe(true)
    expect(p.isCrossOrg).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
    expect(p.nonclinicalScope).toEqual({ kind: 'unrestricted' })
  })

  it('X-Org-Context from a practice-group Waterloo grant does not reveal AudHQ', async () => {
    const net = new Org()
    net.id = 1
    net.slug = 'pg'
    net.type = ORG_TYPE_BY_KEY.get('network')!.code
    net.isPracticeGroup = true
    net.deactivatedAt = null
    const pracA = new Org()
    pracA.id = 2
    pracA.slug = 'practice-a'
    pracA.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    pracA.deactivatedAt = null
    const rel = new OrgRelationship()
    rel.id = 1
    rel.sourceOrgId = 1
    rel.targetOrgId = 2
    rel.context = portfolio
    rel.isHipaaBa = false
    rel.deactivatedAt = null
    const ds = chainDs(
      [net, pracA],
      [rel],
      [
        { id: 10, orgId: 2, deactivatedAt: null },
        { id: 20, orgId: 3, deactivatedAt: null },
      ],
      [
        { id: 50, orgId: 1, slug: 'waterloo', deactivatedAt: null },
        { id: 201, orgId: 2, slug: 'waterloo-a', deactivatedAt: null },
        { id: 202, orgId: 3, slug: 'waterloo-b', deactivatedAt: null },
      ],
    ) as unknown as DataSource
    const p = makePrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'pg',
      isAdmin: true,
      orgType: net.type,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [50, 201, 202],
        operatingUnitSlugs: ['waterloo'],
        locationIds: [10, 20],
      },
    })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'pg'
    p.effectiveOrgType = net.type
    const m = createOrgContextMiddleware(ds)
    const req = {
      principal: p,
      headers: { 'x-org-context': 'practice-a' },
      audit: null,
    } as unknown as Request
    let nexted = false
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {
        nexted = true
      },
    )
    expect(nexted).toBe(true)
    expect(p.isCrossOrg).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
    expect(p.nonclinicalScope).toEqual({
      kind: 'units',
      operatingUnitIds: [201],
      operatingUnitSlugs: ['waterloo-a'],
      locationIds: [10],
    })
  })

  it('stakeholder on path sets canAccessPhi false', async () => {
    const inv = new Org()
    inv.id = 1
    inv.slug = 'inv'
    inv.type = ORG_TYPE_BY_KEY.get('investor')!.code
    inv.deactivatedAt = null
    const net = new Org()
    net.id = 2
    net.slug = 'net'
    net.type = ORG_TYPE_BY_KEY.get('network')!.code
    net.deactivatedAt = null
    const prac = new Org()
    prac.id = 3
    prac.slug = 'clinic'
    prac.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    prac.deactivatedAt = null
    const r1 = new OrgRelationship()
    r1.id = 1
    r1.sourceOrgId = 1
    r1.targetOrgId = 2
    r1.context = stakeholder
    r1.isHipaaBa = false
    r1.deactivatedAt = null
    const r2 = new OrgRelationship()
    r2.id = 2
    r2.sourceOrgId = 2
    r2.targetOrgId = 3
    r2.context = portfolio
    r2.isHipaaBa = false
    r2.deactivatedAt = null
    const ds = chainDs([inv, net, prac], [r1, r2]) as unknown as DataSource
    const p = makePrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'inv',
      isAdmin: true,
      orgType: inv.type,
    })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'inv'
    p.effectiveOrgType = inv.type
    const m = createOrgContextMiddleware(ds)
    const req = {
      principal: p,
      headers: { 'x-org-context': 'clinic' },
      audit: null,
    } as unknown as Request
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {},
    )
    expect(p.effectiveOrgId).toBe(3)
    expect(p.isCrossOrg).toBe(true)
    expect(p.canAccessPhi).toBe(false)
  })

  it('a within-five-edge grant does not restore PHI on a stakeholder-reached practice', async () => {
    const net = new Org()
    net.id = 1
    net.slug = 'net'
    net.type = ORG_TYPE_BY_KEY.get('network')!.code
    net.deactivatedAt = null
    const prac = new Org()
    prac.id = 2
    prac.slug = 'clinic'
    prac.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    prac.deactivatedAt = null
    const support = new OrgRelationship()
    support.id = 1
    support.sourceOrgId = 1
    support.targetOrgId = 2
    support.context = supportService
    support.isHipaaBa = false
    support.deactivatedAt = null
    const stake = new OrgRelationship()
    stake.id = 2
    stake.sourceOrgId = 1
    stake.targetOrgId = 2
    stake.context = stakeholder
    stake.isHipaaBa = false
    stake.deactivatedAt = null
    const ds = chainDs([net, prac], [support, stake]) as unknown as DataSource
    const p = makePrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'net',
      isAdmin: true,
      orgType: net.type,
    })
    p.effectiveOrgId = 1
    p.effectiveOrgSlug = 'net'
    p.effectiveOrgType = net.type
    const m = createOrgContextMiddleware(ds)
    const req = {
      principal: p,
      headers: { 'x-org-context': 'clinic' },
      audit: null,
    } as unknown as Request
    let nexted = false
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {
        nexted = true
      },
    )
    expect(nexted).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
    expect(p.canAccessPhi).toBe(false)
    expect(p.stakeholderEntry).toBe(true)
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
    } as unknown as Request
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
    } as unknown as Response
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
    } as unknown as Request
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
    } as unknown as Response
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
    const req = { principal: p, headers: { 'x-org-context': 'far' } } as unknown as Request
    let nexted = false
    await m(
      req,
      { status: () => req, type: () => req, json: () => req } as unknown as Response,
      () => {
        nexted = true
      },
    )
    expect(nexted).toBe(true)
    expect(p.effectiveOrgId).toBe(2)
  })
})
