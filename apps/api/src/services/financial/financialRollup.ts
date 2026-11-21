import { In, IsNull, type DataSource } from 'typeorm'
import type { FinancialMonthToDateTotals, FinancialRollupNode } from '@quiver/types'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { VcpOrgRollupService } from '../vcp/vcpOrgRollupService'
import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import type { FinancialCatalog, FinancialLocationMeta } from './financialCatalog'
import { addFinancialTotals, emptyFinancialTotals } from './financialMoneyFold'

export const FINANCIAL_ROLLUP_ROOT_ID = 'root'
export const FINANCIAL_ROLLUP_ROOT_NAME = 'Total'

export type FinancialRollupPracticeOrg = {
  id: number
  slug: string
  name: string
  isPracticeGroup: boolean
}

export type FinancialRollupUnit = {
  id: number
  slug: string
  name: string
  orgId: number
}

export type FinancialRollupContainment = {
  networks: Array<{ id: number; slug: string; name: string; parentOrgId: number | null }>
  practices: Array<{ id: number; slug: string; name: string; parentOrgId: number | null }>
}

type MutableTreeNode = {
  id: string
  kind: FinancialRollupNode['kind']
  name: string
  parentId: string | null
  slug: string | null
  locationId: number | null
  timeZone: string | null
  childIds: string[]
}

function networkNodeId(slug: string): string {
  return `network:${slug}`
}

function practiceNodeId(slug: string): string {
  return `practice:${slug}`
}

function operatingUnitNodeId(slug: string): string {
  return `ou:${slug}`
}

function locationNodeId(slug: string): string {
  return `loc:${slug}`
}

function unattributedNodeId(practiceSlug: string | null): string {
  return practiceSlug != null ? `unattributed:${practiceSlug}` : 'unattributed'
}

function promoteSingleTopLevelChild(nodes: Map<string, MutableTreeNode>): void {
  const root = nodes.get(FINANCIAL_ROLLUP_ROOT_ID)
  if (root == null || root.childIds.length !== 1) return
  const onlyChildId = root.childIds[0]!
  const onlyChild = nodes.get(onlyChildId)
  if (onlyChild == null) return
  nodes.delete(FINANCIAL_ROLLUP_ROOT_ID)
  onlyChild.parentId = null
  for (const node of nodes.values()) {
    if (node.parentId === FINANCIAL_ROLLUP_ROOT_ID) {
      node.parentId = onlyChildId
    }
  }
}

function pruneEmptyNodes(nodes: Map<string, MutableTreeNode>): void {
  let changed = true
  while (changed) {
    changed = false
    for (const [id, node] of [...nodes.entries()]) {
      if (node.kind === 'root') continue
      const hasLeaves =
        node.kind === 'location' || node.kind === 'unattributed'
          ? node.locationId != null
          : node.childIds.length > 0
      if (hasLeaves) continue
      const parent = node.parentId != null ? nodes.get(node.parentId) : null
      if (parent != null) {
        parent.childIds = parent.childIds.filter((cid) => cid !== id)
      }
      nodes.delete(id)
      changed = true
    }
  }
}

function foldNodeMoney(
  nodeId: string,
  nodes: Map<string, MutableTreeNode>,
  moneyByLocationId: Map<number, FinancialMonthToDateTotals>,
  cache: Map<string, FinancialMonthToDateTotals>,
): FinancialMonthToDateTotals {
  const cached = cache.get(nodeId)
  if (cached != null) return cached
  const node = nodes.get(nodeId)
  if (node == null) return emptyFinancialTotals()
  if (node.locationId != null) {
    const leaf = moneyByLocationId.get(node.locationId) ?? emptyFinancialTotals()
    cache.set(nodeId, leaf)
    return leaf
  }
  let merged = emptyFinancialTotals()
  for (const childId of node.childIds) {
    merged = addFinancialTotals(merged, foldNodeMoney(childId, nodes, moneyByLocationId, cache))
  }
  cache.set(nodeId, merged)
  return merged
}

/**
 * Practice → operating unit → location adjacency list. Parent cents are the
 * sum of descendant location leaves (catalog already pruned). Same shape as
 * the VCP planner breakout; money is additive, not a second KPI query.
 */
export function buildFinancialRollupNodes(opts: {
  catalog: FinancialCatalog
  moneyByLocationId: Map<number, FinancialMonthToDateTotals>
  practiceOrgs: readonly FinancialRollupPracticeOrg[]
  leafUnits: readonly FinancialRollupUnit[]
  containment: FinancialRollupContainment
  /** When set, practice placement comes from the financial tree, not containment. */
  parentByPracticeId?: ReadonlyMap<number, number | null>
  practiceGroups?: readonly { id: number; slug: string; name: string }[]
}): FinancialRollupNode[] {
  const attributed = opts.catalog.locations.filter((l) => !l.unattributed)
  if (attributed.length === 0 && !opts.catalog.locations.some((l) => l.unattributed)) {
    return []
  }

  const nodes = new Map<string, MutableTreeNode>()
  const ensureNode = (node: MutableTreeNode): MutableTreeNode => {
    const existing = nodes.get(node.id)
    if (existing != null) return existing
    nodes.set(node.id, node)
    return node
  }

  const root: MutableTreeNode = {
    id: FINANCIAL_ROLLUP_ROOT_ID,
    kind: 'root',
    name: FINANCIAL_ROLLUP_ROOT_NAME,
    parentId: null,
    slug: null,
    locationId: null,
    timeZone: null,
    childIds: [],
  }
  ensureNode(root)

  const containmentPracticeById = new Map(opts.containment.practices.map((p) => [p.id, p]))
  const containmentNetworkById = new Map(opts.containment.networks.map((n) => [n.id, n]))
  const practiceGroupById = new Map((opts.practiceGroups ?? []).map((group) => [group.id, group]))

  if (opts.parentByPracticeId != null) {
    for (const group of practiceGroupById.values()) {
      const id = networkNodeId(group.slug)
      ensureNode({
        id,
        kind: 'network',
        name: group.name,
        parentId: FINANCIAL_ROLLUP_ROOT_ID,
        slug: group.slug,
        locationId: null,
        timeZone: null,
        childIds: [],
      })
      if (!root.childIds.includes(id)) root.childIds.push(id)
    }
  }

  for (const network of opts.containment.networks) {
    const id = networkNodeId(network.slug)
    const parentId =
      network.parentOrgId != null && containmentNetworkById.has(network.parentOrgId)
        ? networkNodeId(containmentNetworkById.get(network.parentOrgId)!.slug)
        : FINANCIAL_ROLLUP_ROOT_ID
    ensureNode({
      id,
      kind: 'network',
      name: network.name,
      parentId,
      slug: network.slug,
      locationId: null,
      timeZone: null,
      childIds: [],
    })
    const parent = nodes.get(parentId)
    if (parent != null && !parent.childIds.includes(id)) {
      parent.childIds.push(id)
    }
  }

  const practiceParentId = (practiceOrgId: number): string => {
    if (opts.parentByPracticeId != null) {
      const parentOrgId = opts.parentByPracticeId.get(practiceOrgId) ?? null
      if (parentOrgId != null) {
        const group = practiceGroupById.get(parentOrgId)
        if (group != null) return networkNodeId(group.slug)
      }
      return FINANCIAL_ROLLUP_ROOT_ID
    }
    const contained = containmentPracticeById.get(practiceOrgId)
    if (contained?.parentOrgId != null) {
      const parentNetwork = containmentNetworkById.get(contained.parentOrgId)
      if (parentNetwork != null) {
        return networkNodeId(parentNetwork.slug)
      }
    }
    return FINANCIAL_ROLLUP_ROOT_ID
  }

  const locationsByOrg = new Map<number, FinancialLocationMeta[]>()
  for (const loc of attributed) {
    if (loc.orgId == null) continue
    const list = locationsByOrg.get(loc.orgId) ?? []
    list.push(loc)
    locationsByOrg.set(loc.orgId, list)
  }

  const leafUnitIds = new Set(opts.leafUnits.map((u) => u.id))

  for (const org of opts.practiceOrgs) {
    const id = practiceNodeId(org.slug)
    const parentId = practiceParentId(org.id)
    const practiceNode = ensureNode({
      id,
      kind: 'practice',
      name: org.name,
      parentId,
      slug: org.slug,
      locationId: null,
      timeZone: null,
      childIds: [],
    })
    const parent = nodes.get(parentId)
    if (parent != null && !parent.childIds.includes(id)) {
      parent.childIds.push(id)
    }

    const practiceLocations = locationsByOrg.get(org.id) ?? []
    const locationsByOu = new Map<number, FinancialLocationMeta[]>()
    const unassigned: FinancialLocationMeta[] = []
    for (const loc of practiceLocations) {
      if (loc.operatingUnitId != null) {
        const list = locationsByOu.get(loc.operatingUnitId) ?? []
        list.push(loc)
        locationsByOu.set(loc.operatingUnitId, list)
      } else {
        unassigned.push(loc)
      }
    }

    for (const unit of opts.leafUnits.filter((u) => u.orgId === org.id)) {
      const unitLocs = locationsByOu.get(unit.id) ?? []
      if (unitLocs.length === 0) continue
      locationsByOu.delete(unit.id)
      const ouId = operatingUnitNodeId(unit.slug)
      const ouNode = ensureNode({
        id: ouId,
        kind: 'operating_unit',
        name: unit.name,
        parentId: id,
        slug: unit.slug,
        locationId: null,
        timeZone: null,
        childIds: [],
      })
      practiceNode.childIds.push(ouId)

      for (const loc of unitLocs) {
        if (loc.slug == null) continue
        const locId = locationNodeId(loc.slug)
        ensureNode({
          id: locId,
          kind: 'location',
          name: loc.name,
          parentId: ouId,
          slug: loc.slug,
          locationId: loc.id,
          timeZone: loc.timeZone,
          childIds: [],
        })
        ouNode.childIds.push(locId)
      }
    }

    for (const [, orphanLocs] of locationsByOu) {
      for (const loc of orphanLocs) {
        if (loc.operatingUnitId != null && leafUnitIds.has(loc.operatingUnitId)) {
          continue
        }
        if (loc.slug == null) continue
        const locId = locationNodeId(loc.slug)
        ensureNode({
          id: locId,
          kind: 'location',
          name: loc.name,
          parentId: id,
          slug: loc.slug,
          locationId: loc.id,
          timeZone: loc.timeZone,
          childIds: [],
        })
        practiceNode.childIds.push(locId)
      }
    }

    for (const loc of unassigned) {
      if (loc.slug == null) continue
      const locId = locationNodeId(loc.slug)
      ensureNode({
        id: locId,
        kind: 'location',
        name: loc.name,
        parentId: id,
        slug: loc.slug,
        locationId: loc.id,
        timeZone: loc.timeZone,
        childIds: [],
      })
      practiceNode.childIds.push(locId)
    }
  }

  const unattributed = opts.catalog.locations.find((l) => l.unattributed)
  if (unattributed != null) {
    const practiceNodes = [...nodes.values()].filter((n) => n.kind === 'practice')
    const solePractice = practiceNodes.length === 1 ? practiceNodes[0] : null
    const parentId = solePractice?.id ?? FINANCIAL_ROLLUP_ROOT_ID
    const unId = unattributedNodeId(solePractice?.slug ?? null)
    ensureNode({
      id: unId,
      kind: 'unattributed',
      name: unattributed.name,
      parentId,
      slug: null,
      locationId: UNATTRIBUTED_LOCATION_ID,
      timeZone: unattributed.timeZone,
      childIds: [],
    })
    const parent = nodes.get(parentId)
    if (parent != null && !parent.childIds.includes(unId)) {
      parent.childIds.push(unId)
    }
  }

  promoteSingleTopLevelChild(nodes)
  pruneEmptyNodes(nodes)

  const moneyCache = new Map<string, FinancialMonthToDateTotals>()
  const responseNodes: FinancialRollupNode[] = []
  for (const node of nodes.values()) {
    const money = foldNodeMoney(node.id, nodes, opts.moneyByLocationId, moneyCache)
    responseNodes.push({
      id: node.id,
      parentId: node.parentId,
      kind: node.kind,
      slug: node.slug,
      name: node.name,
      unattributed: node.kind === 'unattributed',
      timeZone: node.timeZone,
      invoicedCents: money.invoicedCents,
      deliveredCents: money.deliveredCents,
      deliveredUnverifiedCents: money.deliveredUnverifiedCents,
      collectedCents: money.collectedCents,
      adjustmentCents: money.adjustmentCents,
    })
  }

  responseNodes.sort((a, b) => {
    if (a.parentId === b.parentId) return a.name.localeCompare(b.name)
    return a.id.localeCompare(b.id)
  })
  return responseNodes
}

export async function loadFinancialRollupTree(
  dataSource: DataSource,
  focusOrgId: number,
  catalog: FinancialCatalog,
  moneyByLocationId: Map<number, FinancialMonthToDateTotals>,
): Promise<FinancialRollupNode[]> {
  if (catalog.locations.length === 0) return []

  const practiceOrgs =
    catalog.orgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(catalog.orgIds), deactivatedAt: IsNull() },
          select: ['id', 'slug', 'name', 'isPracticeGroup'],
        })

  const practiceOrgIds = practiceOrgs.filter((o) => o.isPracticeGroup !== true).map((o) => o.id)

  const operatingUnits =
    practiceOrgIds.length === 0
      ? []
      : await dataSource.getRepository(OperatingUnit).find({
          where: { orgId: In(practiceOrgIds), deactivatedAt: IsNull() },
        })

  const unitOrgIds = [...new Set(operatingUnits.map((u) => u.orgId))]
  const unitOrgs =
    unitOrgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(unitOrgIds), deactivatedAt: IsNull() },
          select: ['id', 'isPracticeGroup'],
        })
  const groupOrgIds = new Set(unitOrgs.filter((o) => o.isPracticeGroup === true).map((o) => o.id))
  const leafUnits: FinancialRollupUnit[] = operatingUnits
    .filter((u) => !groupOrgIds.has(u.orgId))
    .map((u) => ({ id: u.id, slug: u.slug, name: u.name, orgId: u.orgId }))

  const tree = await new VcpOrgRollupService(dataSource).authorizedFinancialTree(focusOrgId)
  const parentIds = [
    ...new Set(
      practiceOrgs
        .map((org) => tree.parentByPracticeId.get(org.id))
        .filter((id): id is number => id != null),
    ),
  ]
  const practiceGroups =
    parentIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(parentIds), deactivatedAt: IsNull() },
          select: ['id', 'slug', 'name'],
        })

  return buildFinancialRollupNodes({
    catalog,
    moneyByLocationId,
    practiceOrgs: practiceOrgs.map((o) => ({
      id: o.id,
      slug: o.slug,
      name: o.name,
      isPracticeGroup: o.isPracticeGroup === true,
    })),
    leafUnits,
    containment: { networks: [], practices: [] },
    parentByPracticeId: tree.parentByPracticeId,
    practiceGroups: practiceGroups.map((group) => ({
      id: group.id,
      slug: group.slug,
      name: group.name,
    })),
  })
}
