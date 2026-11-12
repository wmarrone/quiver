import { FindOperator, type DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../../entities/Org'
import { OrgRelationship } from '../../../entities/OrgRelationship'
import { ORG_NETWORK_MAX_DEPTH } from '../../orgNetwork/orgNetworkService'
import {
  collectDownwardPractices,
  resolveOpsContainmentGraph,
  resolveOpsScope,
} from '../../operational/resolveOpsScope'
import { resolveMergedOrgAdmission } from '../../authz/mergedOrgAdmission'
import {
  applyFinancialReach,
  FinancialTreePlacementError,
  loadAuthorizedFinancialTree,
  mergeFinancialEntry,
  VcpOrgRollupService,
} from '../vcpOrgRollupService'

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code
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
  isPracticeGroup: boolean
}

type RelRow = {
  id: number
  sourceOrgId: number
  targetOrgId: number
  context: number
  deactivatedAt: Date | null
}

type Where = Record<string, unknown>

function org(
  id: number,
  type: number,
  slug: string,
  deactivatedAt: Date | null = null,
  isPracticeGroup = false,
): OrgRow {
  return {
    id,
    type,
    slug,
    name: slug,
    deactivatedAt,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup,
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

function rollup(
  orgs: OrgRow[],
  rels: RelRow[],
): { service: VcpOrgRollupService; calls: Calls; dataSource: never } {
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
  return {
    service: new VcpOrgRollupService(dataSource as never),
    calls,
    dataSource: dataSource as never,
  }
}

describe('VcpOrgRollupService', () => {
  it('keeps stakeholder PHI off when a general grant would allow it', () => {
    expect(
      mergeFinancialEntry(
        { canAccessPhi: true, accessLevel: 'full' },
        {
          orgId: 2,
          canAccessPhi: false,
          stakeholderOnly: true,
          accessLevel: 'read',
          practiceGroupParentId: null,
        },
      ),
    ).toEqual({ canAccessPhi: false, accessLevel: 'full' })
  })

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

  it('keeps the ops depth cap and includes the practice past it in the financial tree', async () => {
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
    orgs.push(org(200, NETWORK, 'practice-group', null, true))
    orgs.push(org(201, AUD_PRACTICE, 'past-cap'))
    rels.push(rel(rels.length + 1, previous, 200, HOLDING))
    rels.push(rel(rels.length + 1, 200, 201, PORTFOLIO))
    orgs.push(org(300, SUPPORT_SERVICE, 'support-stop'))
    orgs.push(org(301, AUD_PRACTICE, 'behind-support'))
    rels.push(rel(rels.length + 1, previous, 300, HOLDING))
    rels.push(rel(rels.length + 1, 300, 301, PORTFOLIO))

    const { service, dataSource } = rollup(orgs, rels)
    const ops = await collectDownwardPractices(dataSource, 1, 0)
    expect(ops.map((practice) => practice.id)).toEqual([100])

    const tree = await service.authorizedFinancialTree(1)
    expect(tree.orgIds).toEqual([100, 201])
    expect(tree.orgSlugs).toEqual(['in-range', 'past-cap'])
    expect(tree.parentByPracticeId.get(201)).toBe(200)
    expect(tree.orgIds).not.toContain(301)
    expect(tree.switchTargetIds).not.toContain(300)
  })

  it('fails when two paths name different practice-group parents', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'root'),
        org(2, NETWORK, 'group-a', null, true),
        org(3, NETWORK, 'group-b', null, true),
        org(10, AUD_PRACTICE, 'shared'),
      ],
      [
        rel(1, 1, 2, HOLDING),
        rel(2, 1, 3, HOLDING),
        rel(3, 2, 10, PORTFOLIO),
        rel(4, 3, 10, PORTFOLIO),
      ],
    )
    await expect(service.authorizedFinancialTree(1)).rejects.toBeInstanceOf(
      FinancialTreePlacementError,
    )
    await expect(service.resolvePracticeOrgs(1)).rejects.toBeInstanceOf(FinancialTreePlacementError)
  })

  it('fails when a shared network would place one practice under two groups', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'root'),
        org(2, NETWORK, 'group-a', null, true),
        org(3, NETWORK, 'group-b', null, true),
        org(4, NETWORK, 'shared'),
        org(10, AUD_PRACTICE, 'practice'),
      ],
      [
        rel(1, 1, 2, HOLDING),
        rel(2, 1, 3, HOLDING),
        rel(3, 2, 4, HOLDING),
        rel(4, 3, 4, HOLDING),
        rel(5, 4, 10, PORTFOLIO),
      ],
    )
    await expect(service.authorizedFinancialTree(1)).rejects.toBeInstanceOf(
      FinancialTreePlacementError,
    )
    await expect(service.resolvePracticeOrgs(1)).rejects.toBeInstanceOf(FinancialTreePlacementError)
  })

  it('fails when one path names a practice group and another names none', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'root'),
        org(2, NETWORK, 'group', null, true),
        org(10, AUD_PRACTICE, 'practice'),
      ],
      [rel(1, 1, 10, PORTFOLIO), rel(2, 1, 2, HOLDING), rel(3, 2, 10, PORTFOLIO)],
    )
    await expect(service.authorizedFinancialTree(1)).rejects.toBeInstanceOf(
      FinancialTreePlacementError,
    )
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

  it('includes a stakeholder target the focus sources and excludes support and a further stakeholder', async () => {
    const { service, dataSource } = rollup(
      [
        org(1, NETWORK, 'network'),
        org(10, AUD_PRACTICE, 'own-practice'),
        org(11, AUD_PRACTICE, 'support-client'),
        org(12, AUD_PRACTICE, 'stakeholder-practice'),
        org(13, AUD_PRACTICE, 'further-company'),
      ],
      [
        rel(1, 1, 10, PORTFOLIO),
        rel(2, 1, 11, SUPPORT),
        rel(3, 1, 12, STAKEHOLDER),
        rel(4, 12, 13, STAKEHOLDER),
      ],
    )

    const result = await service.resolvePracticeOrgs(1)
    expect(result).toEqual({
      orgIds: [10, 12],
      orgSlugs: ['own-practice', 'stakeholder-practice'],
    })
    const tree = await service.authorizedFinancialTree(1)
    expect(tree.nodesByOrgId.get(12)?.canAccessPhi).toBe(false)
    expect(tree.nodesByOrgId.get(12)?.stakeholderOnly).toBe(true)
    expect(tree.nodesByOrgId.get(10)?.canAccessPhi).toBe(true)
    expect(tree.nodesByOrgId.get(10)?.stakeholderOnly).toBe(false)
    const ds = dataSource as unknown as DataSource
    const grantArgs = { sourceOrgId: 1, isAdmin: true, isPlatformAdmin: false, financialNode: null }
    const stakeholderGrant = await resolveMergedOrgAdmission(ds, { ...grantArgs, targetOrgId: 12 })
    const openGrant = await resolveMergedOrgAdmission(ds, { ...grantArgs, targetOrgId: 10 })
    expect(stakeholderGrant.admission?.stakeholderReadOnly).toBe(true)
    expect(stakeholderGrant.admission?.canAccessPhi).toBe(false)
    expect(openGrant.admission?.stakeholderReadOnly).toBe(false)
    expect(openGrant.admission?.canAccessPhi).toBe(true)
    const stakeholderTree = await resolveMergedOrgAdmission(ds, {
      sourceOrgId: 1,
      targetOrgId: 12,
      isAdmin: true,
      isPlatformAdmin: false,
      financialNode: tree.nodesByOrgId.get(12) ?? null,
    })
    const openTree = await resolveMergedOrgAdmission(ds, {
      sourceOrgId: 1,
      targetOrgId: 10,
      isAdmin: true,
      isPlatformAdmin: false,
      financialNode: tree.nodesByOrgId.get(10) ?? null,
    })
    expect(stakeholderTree.admission?.stakeholderReadOnly).toBe(true)
    expect(openTree.admission?.stakeholderReadOnly).toBe(false)

    const ops = await resolveOpsScope(dataSource, 1)
    expect(ops?.practices.map((practice) => practice.id)).toEqual([10])
    const containment = await resolveOpsContainmentGraph(dataSource, 1)
    expect(containment.practices.map((practice) => practice.id)).toEqual([10])
    const downward = await collectDownwardPractices(dataSource, 1, 0)
    expect(downward.map((practice) => practice.id)).toEqual([10])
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

  it('gives a support-service org an empty rollup and a stakeholder source its own targets', async () => {
    const support = rollup(
      [
        org(1, SUPPORT_SERVICE, 'support'),
        org(10, AUD_PRACTICE, 'client-p'),
        org(11, AUD_PRACTICE, 'client-q'),
        org(12, AUD_PRACTICE, 'stakeholder-target'),
      ],
      [rel(1, 1, 10, SUPPORT), rel(2, 1, 11, SUPPORT), rel(3, 1, 12, STAKEHOLDER)],
    )
    await expect(support.service.resolvePracticeOrgs(1)).resolves.toEqual({
      orgIds: [],
      orgSlugs: [],
    })

    const heldPractice = rollup(
      [
        org(2, INVESTOR, 'investor'),
        org(3, NETWORK, 'parent-network'),
        org(12, AUD_PRACTICE, 'held'),
      ],
      [rel(1, 3, 12, PORTFOLIO), rel(2, 2, 12, STAKEHOLDER)],
    )
    await expect(heldPractice.service.resolvePracticeOrgs(2)).resolves.toEqual({
      orgIds: [12],
      orgSlugs: ['held'],
    })
    await expect(heldPractice.service.authorizedFinancialTree(2)).resolves.toMatchObject({
      switchTargetIds: [2, 12],
    })

    const deepGroupId = 10
    const deepPracticeId = 21
    const pastSupportId = 22
    const secondRootId = 30
    const deep = rollup(
      [
        org(4, NETWORK, 'source'),
        org(5, NETWORK, 'invested-network'),
        org(6, NETWORK, 'deep-6'),
        org(7, NETWORK, 'deep-7'),
        org(8, NETWORK, 'deep-8'),
        org(9, NETWORK, 'deep-9'),
        org(deepGroupId, NETWORK, 'deep-group', null, true),
        org(deepPracticeId, AUD_PRACTICE, 'deep-practice'),
        org(40, SUPPORT_SERVICE, 'deep-support'),
        org(pastSupportId, AUD_PRACTICE, 'past-support'),
        org(secondRootId, AUD_PRACTICE, 'second-root'),
        org(31, AUD_PRACTICE, 'not-sourced'),
      ],
      [
        rel(1, 4, 5, STAKEHOLDER),
        rel(2, 5, 6, HOLDING),
        rel(3, 6, 7, HOLDING),
        rel(4, 7, 8, HOLDING),
        rel(5, 8, 9, HOLDING),
        rel(6, 9, deepGroupId, HOLDING),
        rel(7, deepGroupId, deepPracticeId, PORTFOLIO),
        rel(8, deepGroupId, 40, HOLDING),
        rel(9, 40, pastSupportId, PORTFOLIO),
        rel(10, 4, secondRootId, STAKEHOLDER),
        rel(11, 5, 31, STAKEHOLDER),
      ],
    )
    const tree = await deep.service.authorizedFinancialTree(4)
    expect(tree.orgIds).toEqual([deepPracticeId, secondRootId])
    expect(tree.parentByPracticeId.get(deepPracticeId)).toBe(deepGroupId)
    expect(tree.orgIds).not.toContain(pastSupportId)
    expect(tree.orgIds).not.toContain(31)
    expect(new Set(tree.orgIds).size).toBe(tree.orgIds.length)

    const retiredLink = rollup(
      [org(6, INVESTOR, 'retired-link'), org(60, AUD_PRACTICE, 'unlinked')],
      [rel(1, 6, 60, STAKEHOLDER, RETIRED)],
    )
    await expect(retiredLink.service.resolvePracticeOrgs(6)).resolves.toEqual({
      orgIds: [],
      orgSlugs: [],
    })
    const retiredPractice = rollup(
      [org(7, INVESTOR, 'retired-practice-source'), org(70, AUD_PRACTICE, 'retired', RETIRED)],
      [rel(1, 7, 70, STAKEHOLDER)],
    )
    await expect(retiredPractice.service.resolvePracticeOrgs(7)).resolves.toEqual({
      orgIds: [],
      orgSlugs: [],
    })
    const retiredSource = rollup(
      [org(8, INVESTOR, 'retired-source', RETIRED), org(80, AUD_PRACTICE, 'still-there')],
      [rel(1, 8, 80, STAKEHOLDER)],
    )
    await expect(retiredSource.service.resolvePracticeOrgs(8)).resolves.toEqual({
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
    expect(calls).toEqual({ orgFind: 0, orgFindOne: 4, relFind: 3 })
  })

  it('a switch does not adopt stakeholder targets of the org being viewed', async () => {
    const { service } = rollup(
      [
        org(1, INVESTOR, 'investor'),
        org(2, NETWORK, 'company'),
        org(3, AUD_PRACTICE, 'owned'),
        org(4, AUD_PRACTICE, 'theirs'),
      ],
      [rel(1, 1, 2, STAKEHOLDER), rel(2, 2, 3, PORTFOLIO), rel(3, 2, 4, STAKEHOLDER)],
    )
    const home = await service.authorizedFinancialTree(1)
    expect(home.orgIds).toEqual([3])
    expect(home.orgIds).not.toContain(4)
    await expect(service.resolvePracticeOrgs(2, 1)).resolves.toEqual({
      orgIds: [3],
      orgSlugs: ['owned'],
    })
    await expect(service.resolvePracticeOrgs(4, 1)).resolves.toEqual({
      orgIds: [],
      orgSlugs: [],
    })
    await expect(service.resolvePracticeOrgs(2)).resolves.toEqual({
      orgIds: [3, 4],
      orgSlugs: ['owned', 'theirs'],
    })
  })

  it('sticks a stakeholder reach to the node and its descendants in either edge order', () => {
    const childIds = new Map<number, readonly number[]>([
      [2, [12, 3]],
      [3, [13]],
    ])
    const portfolioFirst = { restricted: new Set<number>(), childIds }
    applyFinancialReach(portfolioFirst, 11, false)
    applyFinancialReach(portfolioFirst, 11, true)
    applyFinancialReach(portfolioFirst, 2, false)
    applyFinancialReach(portfolioFirst, 2, true)
    const stakeholderFirst = { restricted: new Set<number>(), childIds }
    applyFinancialReach(stakeholderFirst, 11, true)
    applyFinancialReach(stakeholderFirst, 11, false)
    applyFinancialReach(stakeholderFirst, 2, true)
    applyFinancialReach(stakeholderFirst, 2, false)
    expect([...portfolioFirst.restricted].sort((a, b) => a - b)).toEqual([2, 3, 11, 12, 13])
    expect([...stakeholderFirst.restricted].sort((a, b) => a - b)).toEqual([2, 3, 11, 12, 13])
  })

  it('keeps a portfolio-only practice open when the same network also sources a stakeholder path', async () => {
    const { service } = rollup(
      [
        org(1, NETWORK, 'network'),
        org(2, NETWORK, 'shared-group', null, true),
        org(3, NETWORK, 'deeper'),
        org(10, AUD_PRACTICE, 'portfolio-only'),
        org(11, AUD_PRACTICE, 'direct-both'),
        org(12, AUD_PRACTICE, 'group-child'),
        org(13, AUD_PRACTICE, 'deeper-child'),
      ],
      [
        rel(1, 1, 10, PORTFOLIO),
        rel(2, 1, 11, PORTFOLIO),
        rel(3, 1, 11, STAKEHOLDER),
        rel(4, 1, 2, PORTFOLIO),
        rel(5, 1, 2, STAKEHOLDER),
        rel(6, 2, 12, PORTFOLIO),
        rel(7, 2, 3, HOLDING),
        rel(8, 3, 13, PORTFOLIO),
      ],
    )
    const home = await service.authorizedFinancialTree(1)
    expect(home.nodesByOrgId.get(1)?.canAccessPhi).toBe(true)
    expect(home.nodesByOrgId.get(10)?.canAccessPhi).toBe(true)
    expect(home.nodesByOrgId.get(11)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(2)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(12)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(3)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(13)?.canAccessPhi).toBe(false)
    const atGroup = await service.financialTreeForViewer(1, 2)
    expect(atGroup.orgIds).toEqual([12, 13])
    expect(atGroup.nodesByOrgId.get(12)?.canAccessPhi).toBe(false)
    expect(atGroup.nodesByOrgId.get(13)?.canAccessPhi).toBe(false)
    const atPortfolio = await service.financialTreeForViewer(1, 10)
    expect(atPortfolio.nodesByOrgId.get(10)?.canAccessPhi).toBe(true)
    const atChild = await service.financialTreeForViewer(1, 12)
    expect(atChild.orgIds).toEqual([12])
    expect(atChild.parentByPracticeId.get(12)).toBeNull()
    expect(atChild.nodesByOrgId.get(12)?.canAccessPhi).toBe(false)
  })

  it('repropagates when the stakeholder edge is recorded before the children are linked', async () => {
    const { dataSource } = rollup(
      [
        org(1, NETWORK, 'network'),
        org(2, NETWORK, 'shared-group', null, true),
        org(3, NETWORK, 'deeper'),
        org(10, AUD_PRACTICE, 'portfolio-only'),
        org(11, AUD_PRACTICE, 'direct-both'),
        org(12, AUD_PRACTICE, 'group-child'),
        org(13, AUD_PRACTICE, 'deeper-child'),
      ],
      [
        rel(1, 1, 10, PORTFOLIO),
        rel(2, 1, 11, PORTFOLIO),
        rel(3, 1, 11, STAKEHOLDER),
        rel(4, 1, 2, PORTFOLIO),
        rel(5, 1, 2, STAKEHOLDER),
        rel(6, 2, 12, PORTFOLIO),
        rel(7, 2, 3, HOLDING),
        rel(8, 3, 13, PORTFOLIO),
      ],
    )
    const home = await loadAuthorizedFinancialTree(dataSource, 1, {
      stakeholderBeforePortfolio: true,
    })
    expect(home.nodesByOrgId.get(1)?.canAccessPhi).toBe(true)
    expect(home.nodesByOrgId.get(10)?.canAccessPhi).toBe(true)
    expect(home.nodesByOrgId.get(11)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(2)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(12)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(3)?.canAccessPhi).toBe(false)
    expect(home.nodesByOrgId.get(13)?.canAccessPhi).toBe(false)
  })

  it('picks up a child that is linked after the parent was restricted', () => {
    const childIds = new Map<number, number[]>()
    const reach = { restricted: new Set<number>(), childIds }
    applyFinancialReach(reach, 2, true)
    expect(reach.restricted.has(12)).toBe(false)
    childIds.set(2, [12])
    applyFinancialReach(reach, 2, true)
    expect([...reach.restricted].sort((a, b) => a - b)).toEqual([2, 12])
  })

  it('reads an explicit operator target and leaves an investor foreign tree empty', async () => {
    const { service } = rollup(
      [
        org(1, PLATFORM, 'platform'),
        org(2, NETWORK, 'target'),
        org(9, INVESTOR, 'investor'),
        org(10, AUD_PRACTICE, 'owned'),
      ],
      [rel(1, 2, 10, PORTFOLIO)],
    )
    await expect(service.resolvePracticeOrgs(2, 1)).resolves.toEqual({ orgIds: [], orgSlugs: [] })
    await expect(service.resolvePracticeOrgs(2, 1, { operatorGrant: true })).resolves.toEqual({
      orgIds: [10],
      orgSlugs: ['owned'],
    })
    await expect(service.resolvePracticeOrgs(2, 9)).resolves.toEqual({ orgIds: [], orgSlugs: [] })
  })
})
