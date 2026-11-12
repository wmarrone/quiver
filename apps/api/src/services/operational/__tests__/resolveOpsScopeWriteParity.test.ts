import type { Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { readableOpsScope } from '../readableOpsScope'
import { resolveOpsScope } from '../resolveOpsScope'
import { resolveOpsWriteTarget } from '../opsScopeWriteTarget'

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
              | Array<{ sourceOrgId?: number; targetOrgId?: number; context?: number }>
              | { sourceOrgId?: number; targetOrgId?: number; context?: number }
          }) => {
            const wheres = Array.isArray(opts.where) ? opts.where : [opts.where]
            return rels
              .filter(
                (rel) =>
                  rel.deactivatedAt == null &&
                  wheres.some((where) => {
                    if (where.sourceOrgId != null && where.sourceOrgId !== rel.sourceOrgId) {
                      return false
                    }
                    if (where.targetOrgId != null && where.targetOrgId !== rel.targetOrgId) {
                      return false
                    }
                    if (where.context != null && where.context !== rel.context) return false
                    return where.sourceOrgId != null || where.targetOrgId != null
                  }),
              )
              .map((rel) => {
                const row = new OrgRelationship()
                row.sourceOrgId = rel.sourceOrgId
                row.targetOrgId = rel.targetOrgId
                row.context = rel.context
                row.deactivatedAt = rel.deactivatedAt
                row.isHipaaBa = false
                return row
              })
          },
        }
      }
      if (entity === Org) {
        return {
          findOne: async (opts: { where: { id: number } }) => {
            const row = orgs.find((org) => org.id === opts.where.id && org.deactivatedAt == null)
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

function deepFixture(): { rels: RelRow[]; orgs: OrgRow[] } {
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
  orgs.push({ id: 17, slug: 'read-level', name: 'Read level', type: aud, deactivatedAt: null })
  rels.push({ sourceOrgId: 1, targetOrgId: 17, context: portfolio, deactivatedAt: null })
  let covered = 60
  for (let hop = 1; hop <= 6; hop += 1) {
    const id = 80 + hop
    orgs.push({
      id,
      slug: hop === 6 ? 'covered-deep' : `covered-hop-${hop}`,
      name: hop === 6 ? 'Deep covered practice' : `Covered hop ${hop}`,
      type: hop === 6 ? aud : network,
      deactivatedAt: null,
    })
    rels.push({
      sourceOrgId: covered,
      targetOrgId: id,
      context: hop === 6 ? portfolio : holding,
      deactivatedAt: null,
    })
    covered = id
  }
  return { rels, orgs }
}

function response() {
  const statuses: number[] = []
  const res = {
    status(code: number) {
      statuses.push(code)
      return res
    },
    type() {
      return res
    },
    json() {
      return res
    },
    statuses,
  }
  return res
}

describe('uncapped ops scope write parity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lets every in-scope practice pass the owner lookup a write uses, and refuses the stakeholder', async () => {
    const { rels, orgs } = deepFixture()
    const ds = makeDataSource(rels, orgs)
    const scope = await resolveOpsScope(ds, 1)
    expect(scope!.practices.map((practice) => practice.id)).toContain(16)
    expect(scope!.practices.map((practice) => practice.id)).not.toContain(70)

    const caller = testPrincipal({
      userId: 4,
      orgId: 1,
      orgSlug: 'root',
      orgType: network,
      isAdmin: true,
    })
    for (const practice of scope!.practices) {
      const res = response()
      const target = await resolveOpsWriteTarget(ds, caller, {
        ownerPracticeSlug: practice.slug,
        res: res as unknown as Response,
      })
      expect(target?.ownerOrgId).toBe(practice.id)
      expect(res.statuses).not.toContain(404)
    }

    const stakeholder = response()
    const refused = await resolveOpsWriteTarget(ds, caller, {
      ownerPracticeSlug: 'stakeholder-practice',
      res: stakeholder as unknown as Response,
    })
    expect(refused).toBeNull()
    expect(stakeholder.statuses).toContain(404)

    const reader = testPrincipal({
      userId: 6,
      orgId: 1,
      orgSlug: 'root',
      orgType: network,
      isAdmin: false,
    })
    const readLevel = response()
    const readTarget = await resolveOpsWriteTarget(ds, reader, {
      ownerPracticeSlug: 'read-level',
      res: readLevel as unknown as Response,
    })
    expect(readTarget).toBeNull()
    expect(readLevel.statuses).toContain(403)
    const readable = await readableOpsScope(ds, reader)
    expect(readable!.practices.map((practice) => practice.id)).toEqual(
      expect.arrayContaining([16, 17]),
    )
    expect(readable!.practices.map((practice) => practice.id)).not.toContain(70)

    const coverage = await resolveOpsScope(ds, 50)
    const supportCaller = testPrincipal({
      userId: 5,
      orgId: 50,
      orgSlug: 'support',
      orgType: support,
      isAdmin: true,
    })
    const covered = response()
    const coveredTarget = await resolveOpsWriteTarget(ds, supportCaller, {
      ownerPracticeSlug: 'covered',
      res: covered as unknown as Response,
    })
    expect(coverage!.practices.map((practice) => practice.id)).toEqual(
      expect.arrayContaining([61, 86]),
    )
    expect(coveredTarget?.ownerOrgId).toBe(61)
    const deep = response()
    const deepTarget = await resolveOpsWriteTarget(ds, supportCaller, {
      ownerPracticeSlug: 'covered-deep',
      res: deep as unknown as Response,
    })
    expect(deepTarget).toBeNull()
    expect(deep.statuses).toContain(403)
    expect(deep.statuses).not.toContain(404)
    const supportReadable = await readableOpsScope(ds, supportCaller)
    expect(supportReadable!.practices.map((practice) => practice.id)).toContain(61)
    expect(supportReadable!.practices.map((practice) => practice.id)).not.toContain(86)
  })
})
