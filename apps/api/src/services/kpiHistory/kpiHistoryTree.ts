import type { KpiHistoryTreeNode } from '@quiver/types'
import { isPracticeOrgTypeCode } from '@quiver/types'
import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID } from '../../entities/RptOrgLocationMonthlyKpiSnapshot'
import { inScopeLocationIds, type NonclinicalScope } from '../authz/resolveNonclinicalScope'
import {
  buildOrgScopeTree,
  GRANTED_LOCATIONS_NODE_ID,
  type OrgScopeTreeNode,
  practiceNodeId,
} from '../orgScope/buildOrgScopeTree'
import {
  expandOperatingUnitToLocationIds,
  isGroupOperatingUnit,
} from '../operational/expandOperatingUnit'
import type { AuthorizedFinancialTree } from '../vcp/vcpOrgRollupService'
import { descendantPracticeIds } from './descendantPractices'
import type { KpiScopeHit, KpiScopeKind } from './kpiHistoryScopeService'

export type KpiSlice = { orgId: number; locationId: number }

export type KpiCatalogNode = {
  id: string
  scopeKind: KpiScopeKind
  slug: string | null
  label: string
  parentId: string | null
  inactive: boolean
  slices: KpiSlice[]
  childIds: string[]
}

export type KpiHistoryCatalog = {
  nodes: KpiHistoryTreeNode[]
  defaultSelection: string[]
  byId: Map<string, KpiCatalogNode>
}

export type KpiHistorySelection =
  | { ok: true; scope: KpiScopeHit; parts: KpiScopeHit[] }
  | { ok: false; code: 'not_found' | 'bad_request' }

type PracticeRow = { id: number; slug: string; name: string; deactivatedAt: Date | null }

export function emptyKpiHistoryCatalog(): KpiHistoryCatalog {
  return { nodes: [], defaultSelection: [], byId: new Map() }
}

/** Drops a selected id when one of its ancestors is also selected. */
export function normalizeSelection(
  ids: readonly string[],
  parentById: ReadonlyMap<string, string | null>,
): string[] {
  const chosen = new Set(ids)
  return [...chosen].filter((id) => {
    let parent = parentById.get(id) ?? null
    while (parent != null) {
      if (chosen.has(parent)) return false
      parent = parentById.get(parent) ?? null
    }
    return true
  })
}

export function unionSlices(nodes: readonly KpiCatalogNode[]): KpiSlice[] {
  const seen = new Set<string>()
  const slices: KpiSlice[] = []
  for (const node of nodes) {
    for (const slice of node.slices) {
      const key = `${slice.orgId}:${slice.locationId}`
      if (seen.has(key)) continue
      seen.add(key)
      slices.push(slice)
    }
  }
  return slices
}

/**
 * Every node under `node` down to the locations, parents before children, so the
 * page can show each rollup above the rows it adds up.
 */
function descendantsInTreeOrder(
  catalog: KpiHistoryCatalog,
  node: KpiCatalogNode,
): KpiCatalogNode[] {
  const out: KpiCatalogNode[] = []
  const seen = new Set<string>([node.id])
  const walk = (parent: KpiCatalogNode) => {
    for (const id of parent.childIds) {
      const child = catalog.byId.get(id)
      if (child == null || seen.has(id)) continue
      seen.add(id)
      out.push(child)
      walk(child)
    }
  }
  walk(node)
  return out
}

export function resolveKpiHistorySelection(
  catalog: KpiHistoryCatalog,
  nodeIds: readonly string[] | undefined,
): KpiHistorySelection {
  const requested = nodeIds == null || nodeIds.length === 0 ? catalog.defaultSelection : nodeIds
  if (requested.length === 0) return { ok: false, code: 'not_found' }
  for (const id of requested) {
    if (!catalog.byId.has(id)) return { ok: false, code: 'not_found' }
  }
  const parentById = new Map(
    [...catalog.byId.entries()].map(([id, node]) => [id, node.parentId] as const),
  )
  const chosen = normalizeSelection(requested, parentById)
  const chosenNodes = chosen.flatMap((id) => {
    const node = catalog.byId.get(id)
    return node == null ? [] : [node]
  })
  const slices = unionSlices(chosenNodes)
  if (slices.length === 0 || chosenNodes.length === 0) return { ok: false, code: 'not_found' }
  const parts =
    chosenNodes.length === 1
      ? descendantsInTreeOrder(catalog, chosenNodes[0]!)
      : chosenNodes.flatMap((node) => [node, ...descendantsInTreeOrder(catalog, node)])
  return {
    ok: true,
    scope: scopeHit(chosenNodes, slices),
    parts: parts.map((node) => scopeHit([node], node.slices)),
  }
}

export async function assembleKpiHistoryCatalog(
  dataSource: DataSource,
  input: {
    tree: AuthorizedFinancialTree
    effectiveOrgId: number
    viewIsPractice: boolean
    hasPortfolio: boolean
    nonclinicalScope: NonclinicalScope
    practiceRows: readonly PracticeRow[]
    listed: ReadonlySet<number>
  },
): Promise<KpiHistoryCatalog> {
  if (input.tree.orgIds.length === 0 || input.listed.size === 0) return emptyKpiHistoryCatalog()
  const granted = inScopeLocationIds(input.nonclinicalScope)
  if (input.nonclinicalScope.kind !== 'unrestricted') {
    if (!input.viewIsPractice || granted == null || granted.length === 0) {
      return emptyKpiHistoryCatalog()
    }
    return grantedCatalog(dataSource, input.tree.orgIds, granted)
  }
  if (!input.viewIsPractice && !input.hasPortfolio) return emptyKpiHistoryCatalog()
  return orgCatalog(dataSource, input)
}

async function orgCatalog(
  dataSource: DataSource,
  input: {
    tree: AuthorizedFinancialTree
    effectiveOrgId: number
    viewIsPractice: boolean
    practiceRows: readonly PracticeRow[]
    listed: ReadonlySet<number>
  },
): Promise<KpiHistoryCatalog> {
  const orgRows = await dataSource.getRepository(Org).find({
    where: { id: In(input.tree.switchTargetIds) },
    select: ['id', 'slug', 'name', 'type', 'deactivatedAt'],
  })
  const view =
    orgRows.find((org) => org.id === input.effectiveOrgId) ??
    (await dataSource.getRepository(Org).findOne({
      where: { id: input.effectiveOrgId, deactivatedAt: IsNull() },
      select: ['id', 'slug', 'name', 'type', 'deactivatedAt'],
    }))
  if (view == null) return emptyKpiHistoryCatalog()
  const listedPractices = input.practiceRows.filter(
    (row) => input.listed.has(row.id) && row.deactivatedAt == null,
  )
  const self = listedPractices.find((row) => row.id === input.effectiveOrgId)
  if (input.viewIsPractice && self == null) return emptyKpiHistoryCatalog()
  if (!input.viewIsPractice && listedPractices.length === 0) return emptyKpiHistoryCatalog()

  const root = input.viewIsPractice
    ? {
        id: practiceNodeId(self!.slug),
        kind: 'practice' as const,
        name: self!.name,
        slug: self!.slug,
        orgId: self!.id,
      }
    : {
        id: 'root' as const,
        kind: 'root' as const,
        name: view.name,
        slug: view.slug,
        orgId: view.id,
      }

  const parentOf = new Map<number, number>()
  for (const [parentId, children] of input.tree.childIds) {
    for (const child of children) {
      if (!parentOf.has(child)) parentOf.set(child, parentId)
    }
  }
  const networks = orgRows
    .filter(
      (org) =>
        org.id !== input.effectiveOrgId &&
        !isPracticeOrgTypeCode(org.type) &&
        descendantPracticeIds(input.tree, org.id).some((id) =>
          listedPractices.some((row) => row.id === id),
        ),
    )
    .map((org) => ({
      orgId: org.id,
      slug: org.slug,
      name: org.name,
      parentOrgId: parentOf.get(org.id) ?? null,
    }))

  const locations = await dataSource.getRepository(Location).find({
    where: { orgId: In([...input.listed]) },
    select: ['id', 'slug', 'name', 'orgId', 'operatingUnitId', 'deactivatedAt'],
  })
  const stored = await storedLocationIds(dataSource, [...input.listed])
  const visible = locations.filter(
    (row) => row.slug != null && (row.deactivatedAt == null || stored.has(row.id)),
  )
  const units = await dataSource.getRepository(OperatingUnit).find({
    where: { orgId: In([...input.listed]), deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name', 'orgId'],
  })
  const leafUnits: Array<{ id: number; slug: string; name: string; orgId: number }> = []
  const membersByUnit = new Map<number, number[]>()
  for (const unit of units) {
    if (unit.slug == null) continue
    if (await isGroupOperatingUnit(dataSource, unit)) continue
    const memberIds = (
      await expandOperatingUnitToLocationIds(dataSource, unit.id, {
        includeDeactivatedLocations: true,
      })
    ).filter((id) => id > 0)
    const active = visible.filter((row) => row.deactivatedAt == null && memberIds.includes(row.id))
    if (active.length === 0) continue
    leafUnits.push({ id: unit.id, slug: unit.slug, name: unit.name, orgId: unit.orgId })
    membersByUnit.set(unit.id, memberIds)
  }
  const withUnattributed = await unattributedOrgIds(dataSource, [...input.listed])

  const structure = buildOrgScopeTree({
    root,
    networks,
    practices: listedPractices.map((row) => ({
      orgId: row.id,
      slug: row.slug,
      name: row.name,
      parentOrgId: input.tree.parentByPracticeId.get(row.id) ?? null,
      inactive: row.deactivatedAt != null,
    })),
    operatingUnits: leafUnits,
    locations: visible.flatMap((row) =>
      row.slug == null
        ? []
        : [
            {
              id: row.id,
              slug: row.slug,
              name: row.name,
              orgId: row.orgId,
              operatingUnitId: row.operatingUnitId,
              inactive: row.deactivatedAt != null,
            },
          ],
    ),
    unattributedPracticeSlugs: listedPractices
      .filter((row) => withUnattributed.has(row.id))
      .map((row) => row.slug),
  })

  const listedIds = listedPractices.map((row) => row.id)
  return catalogFromStructure(structure, (node) => {
    if (node.kind === 'root') return practiceSlices(listedIds)
    if (node.kind === 'network' && node.orgId != null) {
      return practiceSlices(
        descendantPracticeIds(input.tree, node.orgId).filter((id) =>
          listedPractices.some((row) => row.id === id),
        ),
      )
    }
    if (node.kind === 'practice' && node.orgId != null) return practiceSlices([node.orgId])
    if (node.kind === 'operating_unit' && node.operatingUnitId != null && node.orgId != null) {
      return (membersByUnit.get(node.operatingUnitId) ?? []).map((locationId) => ({
        orgId: node.orgId!,
        locationId,
      }))
    }
    if (node.orgId != null && node.locationId != null) {
      return [{ orgId: node.orgId, locationId: node.locationId }]
    }
    return []
  })
}

async function grantedCatalog(
  dataSource: DataSource,
  orgIds: readonly number[],
  granted: readonly number[],
): Promise<KpiHistoryCatalog> {
  const locations = await dataSource.getRepository(Location).find({
    where: { id: In([...granted]), orgId: In([...orgIds]) },
    select: ['id', 'slug', 'name', 'orgId', 'operatingUnitId', 'deactivatedAt'],
  })
  const stored = await storedLocationIds(dataSource, [...orgIds])
  const visible = locations.filter(
    (row) => row.slug != null && (row.deactivatedAt == null || stored.has(row.id)),
  )
  if (visible.length === 0) return emptyKpiHistoryCatalog()
  const structure = buildOrgScopeTree({
    root: { id: 'root', kind: 'root', name: 'Your locations', slug: null, orgId: null },
    grantedLocations: visible.flatMap((row) =>
      row.slug == null
        ? []
        : [
            {
              id: row.id,
              slug: row.slug,
              name: row.name,
              orgId: row.orgId,
              operatingUnitId: row.operatingUnitId,
              inactive: row.deactivatedAt != null,
            },
          ],
    ),
  })
  return catalogFromStructure(structure, (node) => {
    if (node.kind === 'granted_locations') {
      return visible.flatMap((row) =>
        row.slug == null ? [] : [{ orgId: row.orgId, locationId: row.id }],
      )
    }
    if (node.orgId != null && node.locationId != null) {
      return [{ orgId: node.orgId, locationId: node.locationId }]
    }
    return []
  })
}

function catalogFromStructure(
  structure: readonly OrgScopeTreeNode[],
  slicesFor: (node: OrgScopeTreeNode) => KpiSlice[],
): KpiHistoryCatalog {
  const byId = new Map<string, KpiCatalogNode>()
  for (const node of structure) {
    const slices = slicesFor(node)
    if (slices.length === 0 && node.kind !== 'granted_locations') continue
    byId.set(node.id, {
      id: node.id,
      scopeKind: scopeKindOf(node.kind),
      slug: node.slug,
      label: node.name,
      parentId: node.parentId,
      inactive: node.inactive,
      slices,
      childIds: [],
    })
  }
  for (const node of byId.values()) {
    if (node.parentId == null) continue
    const parent = byId.get(node.parentId)
    if (parent == null) {
      node.parentId = structure.find((row) => row.parentId == null)?.id ?? null
      if (node.parentId != null) byId.get(node.parentId)?.childIds.push(node.id)
      continue
    }
    parent.childIds.push(node.id)
  }
  const nodes: KpiHistoryTreeNode[] = [...byId.values()].map((node) => ({
    id: node.id,
    kind: structure.find((row) => row.id === node.id)?.kind ?? 'root',
    name: node.label,
    slug: node.slug,
    parentId: node.parentId,
    inactive: node.inactive,
  }))
  const root = nodes.find((node) => node.parentId == null)
  return {
    nodes,
    defaultSelection: root == null ? [] : [root.id],
    byId,
  }
}

function scopeHit(nodes: readonly KpiCatalogNode[], slices: readonly KpiSlice[]): KpiScopeHit {
  const one = nodes.length === 1 ? nodes[0] : undefined
  const kind: KpiScopeKind =
    one != null
      ? one.scopeKind
      : slices.some((slice) => slice.locationId > 0)
        ? 'grantedLocations'
        : 'organization'
  const practiceIds = [...new Set(slices.map((slice) => slice.orgId))]
  return {
    ok: true,
    kind,
    nodeId: nodes.map((node) => node.id).join(','),
    slug: one?.slug ?? null,
    label: one != null ? one.label : `${nodes.length} selected`,
    practiceIds,
    locationIds: null,
    slices: [...slices],
    ...(kind === 'organization' || kind === 'practiceGroup' || practiceIds.length > 1
      ? { includedPracticeCount: practiceIds.length }
      : {}),
  }
}

function scopeKindOf(kind: OrgScopeTreeNode['kind']): KpiScopeKind {
  switch (kind) {
    case 'root':
      return 'organization'
    case 'network':
      return 'practiceGroup'
    case 'practice':
      return 'practice'
    case 'operating_unit':
      return 'operatingUnit'
    case 'location':
      return 'location'
    case 'unattributed':
      return 'unattributed'
    case 'granted_locations':
      return 'grantedLocations'
  }
}

function practiceSlices(orgIds: readonly number[]): KpiSlice[] {
  return orgIds.map((orgId) => ({
    orgId,
    locationId: KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
  }))
}

async function storedLocationIds(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Set<number>> {
  if (orgIds.length === 0) return new Set()
  const rows = await dataSource.query<Array<{ locationId: unknown }>>(
    `SELECT DISTINCT location_id AS locationId
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE org_id IN (?) AND location_id > 0`,
    [[...orgIds]],
  )
  const ids = new Set<number>()
  for (const row of rows) {
    const id = Number(row.locationId)
    if (Number.isInteger(id)) ids.add(id)
  }
  return ids
}

async function unattributedOrgIds(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Set<number>> {
  if (orgIds.length === 0) return new Set()
  const rows = await dataSource.query<Array<{ orgId: unknown }>>(
    `SELECT DISTINCT org_id AS orgId
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE org_id IN (?) AND location_id = 0`,
    [[...orgIds]],
  )
  const ids = new Set<number>()
  for (const row of rows) {
    const id = Number(row.orgId)
    if (Number.isInteger(id)) ids.add(id)
  }
  return ids
}

export { GRANTED_LOCATIONS_NODE_ID }
