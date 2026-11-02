import { FindOperator } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import { ORG_NETWORK_MAX_DEPTH } from '../../orgNetwork/orgNetworkService'
import { VcpOrgRollupService } from '../vcpOrgRollupService'

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const AUD_PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_SERVICE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code

const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const SUPPORT = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

const RETIRED = new Date('2020-01-01T00:00:00.000Z')

type OrgRow = {
  id: number
  type: number
  slug: string
  name: string
  deactivatedAt: Date | null
  ehrSystem: number | null
  ehrPracticeId: string | null
}

type RelRow = {
  id: number
  sourceOrgId: number
  targetOrgId: number
  context: number
  deactivatedAt: Date | null
}

type Where = Record<string, unknown>

function org(id: number, type: number, slug: string, deactivatedAt: Date | null = null): OrgRow {
  return {
    id,
    type,
    slug,
    name: slug,
    deactivatedAt,
    ehrSystem: null,
    ehrPracticeId: null,
  }
}

function rel(
  id: number,
  sourceOrgId: number,
  targetOrgId: number,
  context: number,
  deactivatedAt: Date | null = null,
): RelRow {
  return { id, sourceOrgId, targetOrgId, context, deactivatedAt }
}

function matches(row: Record<string, unknown>, where: Where): boolean {
  for (const [key, expected] of Object.entries(where)) {
    const actual = row[key]
    if (expected instanceof FindOperator) {
      if (expected.type === 'isNull') {
        if (actual != null) return false
      } else if (expected.type === 'in') {
        const ids = expected.value as unknown[]
        if (!ids.includes(actual)) return false
      } else {
        throw new Error(`unsupported operator ${expected.type}`)
      }
    } else if (actual !== expected) {
      return false
    }
  }
  return true
}

function filterRows<T extends Record<string, unknown>>(rows: T[], where: Where | Where[]): T[] {
  const clauses = Array.isArray(where) ? where : [where]
  return rows.filter((row) => clauses.some((clause) => matches(row, clause)))
}

type Calls = { orgFind: number; orgFindOne: number; relFind: number }

function rollup(orgs: OrgRow[], rels: RelRow[]): { service: VcpOrgRollupService; calls: Calls } {
  const calls: Calls = { orgFind: 0, orgFindOne: 0, relFind: 0 }
  const orgRepo = {
    findOne: async (opts: { where: Where }) => {
      calls.orgFindOne += 1
      const matches = filterRows(orgs, opts.where)
      return matches[0] ?? null
    },
    find: async (opts: { where: Where | Where[]; order?: { id?: 'ASC' | 'DESC' } }) => {
      calls.orgFind += 1
      let found = filterRows(orgs, opts.where)
      if (opts.order?.id === 'ASC') found = [...found].sort((a, b) => a.id - b.id)
      return found
    },
  }
  const relRepo = {
    find: async (opts: { where: Where | Where[]; order?: { id?: 'ASC' | 'DESC' } }) => {
      calls.relFind += 1
      let found = filterRows(rels, opts.where)
      if (opts.order?.id === 'ASC') found = [...found].sort((a, b) => a.id - b.id)
      return found
    },
  }
  const dataSource = {
    getRepository: (entity: { name?: string }) => {
      if (entity === Org || entity.name === 'Org') return orgRepo
      if (entity === OrgRelationship || entity.name === 'OrgRelationship') return relRepo
      throw new Error(`Unexpected entity ${entity.name}`)
    },
  }
  return { service: new VcpOrgRollupService(dataSource as never), calls }
}

describe('VcpOrgRollupService', () => {
  it('does not walk up from a region into a sibling practice', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'holding'),
        org(2, NETWORK, 'region-1'),
        org(3, NETWORK, 'region-2'),
        org(10, AUD_PRACTICE, 'region-1-practice'),
        org(11, AUD_PRACTICE, 'region-2-practice'),
      ],
      [
        rel(1, 1, 2, HOLDING),
        rel(2, 1, 3, HOLDING),
        rel(3, 2, 10, PORTFOLIO),
        rel(4, 3, 11, PORTFOLIO),
      ],
    )

    const result = await service.resolvePracticeOrgs(2)
    expect(result).toEqual({ orgIds: [10], orgSlugs: ['region-1-practice'] })
  })

  it('does not cross a deactivated org to a practice behind it', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'network'),
        org(2, NETWORK, 'deactivated-middle', RETIRED),
        org(10, AUD_PRACTICE, 'own-practice'),
        org(11, AUD_PRACTICE, 'bridged-practice'),
      ],
      [rel(1, 1, 10, PORTFOLIO), rel(2, 1, 2, HOLDING), rel(3, 2, 11, PORTFOLIO)],
    )

    const result = await service.resolvePracticeOrgs(1)
    expect(result).toEqual({ orgIds: [10], orgSlugs: ['own-practice'] })
  })

  it('ends a cycle and counts a practice reached twice once', async () => {
    const cycle = rollup(
      [
        org(1, NETWORK, 'a'),
        org(2, NETWORK, 'b'),
        org(10, AUD_PRACTICE, 'practice-a'),
        org(11, AUD_PRACTICE, 'practice-b'),
      ],
      [
        rel(1, 1, 2, HOLDING),
        rel(2, 2, 1, HOLDING),
        rel(3, 1, 10, PORTFOLIO),
        rel(4, 2, 11, PORTFOLIO),
      ],
    )
    await expect(cycle.service.resolvePracticeOrgs(1)).resolves.toEqual({
      orgIds: [10, 11],
      orgSlugs: ['practice-a', 'practice-b'],
    })

    const diamond = rollup(
      [
        org(1, NETWORK, 'network'),
        org(2, NETWORK, 'left'),
        org(3, NETWORK, 'right'),
        org(10, AUD_PRACTICE, 'shared'),
      ],
      [
        rel(1, 1, 2, HOLDING),
        rel(2, 1, 3, HOLDING),
        rel(3, 2, 10, PORTFOLIO),
        rel(4, 3, 10, PORTFOLIO),
      ],
    )
    await expect(diamond.service.resolvePracticeOrgs(1)).resolves.toEqual({
      orgIds: [10],
      orgSlugs: ['shared'],
    })
  })

  it('includes a practice at the depth cap and excludes one link further', async () => {
    const orgs: OrgRow[] = [org(1, NETWORK, 'root')]
    const rels: RelRow[] = []
    let previous = 1
    for (let distance = 1; distance < ORG_NETWORK_MAX_DEPTH; distance += 1) {
      const id = distance + 1
      orgs.push(org(id, NETWORK, `hop-${id}`))
      rels.push(rel(rels.length + 1, previous, id, HOLDING))
      previous = id
    }
    orgs.push(org(100, AUD_PRACTICE, 'in-range'))
    rels.push(rel(rels.length + 1, previous, 100, PORTFOLIO))
    orgs.push(org(200, NETWORK, 'past-cap'))
    orgs.push(org(201, AUD_PRACTICE, 'out-of-range'))
    rels.push(rel(rels.length + 1, previous, 200, HOLDING))
    rels.push(rel(rels.length + 1, 200, 201, PORTFOLIO))

    const { service } = rollup(orgs, rels)
    const result = await service.resolvePracticeOrgs(1)
    expect(result).toEqual({ orgIds: [100], orgSlugs: ['in-range'] })
  })

  it('does not join a practice through a support-service edge', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'network'),
        org(2, SUPPORT_SERVICE, 'support'),
        org(3, NETWORK, 'other-network'),
        org(10, AUD_PRACTICE, 'own-practice'),
        org(11, AUD_PRACTICE, 'other-practice'),
      ],
      [
        rel(1, 1, 10, PORTFOLIO),
        rel(2, 2, 10, SUPPORT),
        rel(3, 2, 11, SUPPORT),
        rel(4, 3, 11, PORTFOLIO),
      ],
    )

    const result = await service.resolvePracticeOrgs(1)
    expect(result).toEqual({ orgIds: [10], orgSlugs: ['own-practice'] })
  })

  it('ignores support-service and stakeholder edges that leave the focus org', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'network'),
        org(10, AUD_PRACTICE, 'own-practice'),
        org(11, AUD_PRACTICE, 'support-client'),
        org(12, AUD_PRACTICE, 'stakeholder-practice'),
      ],
      [rel(1, 1, 10, PORTFOLIO), rel(2, 1, 11, SUPPORT), rel(3, 1, 12, STAKEHOLDER)],
    )

    const result = await service.resolvePracticeOrgs(1)
    expect(result).toEqual({ orgIds: [10], orgSlugs: ['own-practice'] })
  })

  it('returns portfolio practices in org-id order', async () => {
    const { service } = rollup(
      [org(1, NETWORK, 'network'), org(20, AUD_PRACTICE, 'alpha'), org(10, AUD_PRACTICE, 'zeta')],
      [rel(1, 1, 20, PORTFOLIO), rel(2, 1, 10, PORTFOLIO)],
    )

    const result = await service.resolvePracticeOrgs(1)
    expect(result).toEqual({ orgIds: [10, 20], orgSlugs: ['zeta', 'alpha'] })
  })

  it('returns a practice focus as itself and does not follow an outgoing edge', async () => {
    const { service, calls } = rollup(
      [org(10, AUD_PRACTICE, 'practice'), org(11, AUD_PRACTICE, 'child')],
      [rel(1, 10, 11, PORTFOLIO)],
    )

    const result = await service.resolvePracticeOrgs(10)
    expect(result).toEqual({ orgIds: [10], orgSlugs: ['practice'] })
    expect(calls.relFind).toBe(0)
  })

  it('returns an empty rollup when the focus org is missing', async () => {
    const { service } = rollup([], [])
    await expect(service.resolvePracticeOrgs(99)).resolves.toEqual({ orgIds: [], orgSlugs: [] })
  })

  it('returns an empty rollup when the focus org is deactivated', async () => {
    const { service } = rollup(
      [org(1, NETWORK, 'retired', RETIRED), org(10, AUD_PRACTICE, 'practice')],
      [rel(1, 1, 10, PORTFOLIO)],
    )
    await expect(service.resolvePracticeOrgs(1)).resolves.toEqual({ orgIds: [], orgSlugs: [] })
  })

  it('omits a deactivated practice target', async () => {
    const { service } = rollup(
      [org(1, NETWORK, 'network'), org(10, AUD_PRACTICE, 'retired-practice', RETIRED)],
      [rel(1, 1, 10, PORTFOLIO)],
    )
    await expect(service.resolvePracticeOrgs(1)).resolves.toEqual({ orgIds: [], orgSlugs: [] })
  })

  it('omits the target of a deactivated portfolio link', async () => {
    const { service } = rollup(
      [org(1, NETWORK, 'network'), org(10, AUD_PRACTICE, 'unlinked')],
      [rel(1, 1, 10, PORTFOLIO, RETIRED)],
    )
    await expect(service.resolvePracticeOrgs(1)).resolves.toEqual({ orgIds: [], orgSlugs: [] })
  })

  it('returns an empty rollup for a support-service org and a stakeholder org', async () => {
    const support = rollup(
      [
        org(1, SUPPORT_SERVICE, 'support'),
        org(10, AUD_PRACTICE, 'client-p'),
        org(11, AUD_PRACTICE, 'client-q'),
      ],
      [rel(1, 1, 10, SUPPORT), rel(2, 1, 11, SUPPORT)],
    )
    await expect(support.service.resolvePracticeOrgs(1)).resolves.toEqual({
      orgIds: [],
      orgSlugs: [],
    })

    const stakeholder = rollup(
      [org(2, INVESTOR, 'investor'), org(12, AUD_PRACTICE, 'held')],
      [rel(1, 2, 12, STAKEHOLDER)],
    )
    await expect(stakeholder.service.resolvePracticeOrgs(2)).resolves.toEqual({
      orgIds: [],
      orgSlugs: [],
    })
  })

  it('reads one link list per expanded network and one org per link target', async () => {
    const { service, calls } = rollup(
      [
        org(1, NETWORK, 'holding'),
        org(2, NETWORK, 'region'),
        org(10, AUD_PRACTICE, 'left'),
        org(11, AUD_PRACTICE, 'right'),
      ],
      [rel(1, 1, 2, HOLDING), rel(2, 2, 10, PORTFOLIO), rel(3, 2, 11, PORTFOLIO)],
    )

    await expect(service.resolvePracticeOrgs(1)).resolves.toEqual({
      orgIds: [10, 11],
      orgSlugs: ['left', 'right'],
    })
    expect(calls).toEqual({ orgFind: 0, orgFindOne: 4, relFind: 2 })
  })
})
