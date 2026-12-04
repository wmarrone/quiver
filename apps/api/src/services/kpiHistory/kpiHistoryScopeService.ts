import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import type { NonclinicalScope } from '../authz/resolveNonclinicalScope'
import { inScopeLocationIds } from '../authz/resolveNonclinicalScope'
import {
  findOperatingUnitInRollup,
  resolveSharedRollupScope,
} from '../financial/financialDashboardScope'
import { expandOperatingUnitToLocationIds } from '../operational/expandOperatingUnit'
import { VcpOrgRollupService, type AuthorizedFinancialTree } from '../vcp/vcpOrgRollupService'

function restrictFinancialTree(
  tree: AuthorizedFinancialTree,
  practiceOrgIds: readonly number[],
): AuthorizedFinancialTree {
  const allow = new Set(practiceOrgIds)
  const kept = tree.orgIds
    .map((id, index) => ({ id, slug: tree.orgSlugs[index] }))
    .filter((row) => allow.has(row.id))
  return {
    ...tree,
    orgIds: kept.map((row) => row.id),
    orgSlugs: kept.map((row) => row.slug ?? ''),
  }
}
import { descendantPracticeIds } from './descendantPractices'
import {
  assembleKpiHistoryCatalog,
  emptyKpiHistoryCatalog,
  type KpiHistoryCatalog,
} from './kpiHistoryTree'

export type KpiScopeKind =
  | 'location'
  | 'operatingUnit'
  | 'practice'
  | 'practiceGroup'
  | 'organization'
  | 'unattributed'
  | 'grantedLocations'

export type KpiScopeFailure = {
  ok: false
  code: 'not_found' | 'bad_request' | 'out_of_unit'
}

export type KpiScopeHit = {
  ok: true
  kind: KpiScopeKind
  /** Tree node id, or a comma-joined list when several nodes are pooled. */
  nodeId?: string
  slug: string | null
  label: string
  practiceIds: number[]
  /** Null means the practice slice (location -1) for each practice. Ignored when `slices` is set. */
  locationIds: number[] | null
  /** Explicit org/location pairs. A mixed selection must not cross these. */
  slices?: Array<{ orgId: number; locationId: number }>
  includedPracticeCount?: number
}

export type KpiHistoryMembership = {
  tree: AuthorizedFinancialTree
  catalog: KpiHistoryCatalog
  practiceBySlug: Map<string, { id: number; name: string; inactive: boolean }>
  groupBySlug: Map<string, { id: number; name: string }>
  viewIsPractice: boolean
}

/** Practice-group ids named by a practice in `orgIds`. A parent above the view is already null. */
export function practiceGroupParentIds(tree: {
  orgIds: readonly number[]
  parentByPracticeId: ReadonlyMap<number, number | null>
}): number[] {
  const practices = new Set(tree.orgIds)
  const ids = new Set<number>()
  for (const practiceId of practices) {
    const parent = tree.parentByPracticeId.get(practiceId)
    if (parent == null) continue
    ids.add(parent)
  }
  return [...ids]
}

export async function loadKpiHistoryMembership(
  dataSource: DataSource,
  input: {
    homeOrgId: number
    effectiveOrgId: number
    effectiveOrgType: number
    hasPortfolio: boolean
    nonclinicalScope: NonclinicalScope
    /** Non-impersonating platform operator admitted to a view outside the home tree. */
    operatorGrant?: boolean
    /**
     * Practice org ids the person may see. Omit for no practice-list limit.
     * An empty list returns an empty catalog.
     */
    assignedPracticeOrgIds?: readonly number[]
    rollup?: VcpOrgRollupService
  },
): Promise<KpiHistoryMembership> {
  const rollup = input.rollup ?? new VcpOrgRollupService(dataSource)
  const loaded = await rollup.financialTreeForViewer(input.homeOrgId, input.effectiveOrgId, {
    operatorGrant: input.operatorGrant === true,
  })
  const tree =
    input.assignedPracticeOrgIds == null
      ? loaded
      : restrictFinancialTree(loaded, input.assignedPracticeOrgIds)
  const practiceRows =
    tree.orgIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(tree.orgIds) },
          select: ['id', 'slug', 'name', 'deactivatedAt'],
        })
  const groupIds = practiceGroupParentIds(tree)
  const groupRows =
    groupIds.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In(groupIds), deactivatedAt: IsNull(), isPracticeGroup: true },
          select: ['id', 'slug', 'name'],
        })
  const practiceBySlug = new Map(
    practiceRows.map((row) => [
      row.slug,
      { id: row.id, name: row.name, inactive: row.deactivatedAt != null },
    ]),
  )
  const groupBySlug = new Map(groupRows.map((row) => [row.slug, { id: row.id, name: row.name }]))
  const viewIsPractice = practiceRows.some((row) => row.id === input.effectiveOrgId)
  const listed =
    tree.orgIds.length === 0 ? new Set<number>() : await practicesToList(dataSource, tree.orgIds)
  const catalog =
    tree.orgIds.length === 0
      ? emptyKpiHistoryCatalog()
      : await assembleKpiHistoryCatalog(dataSource, {
          tree,
          effectiveOrgId: input.effectiveOrgId,
          viewIsPractice,
          hasPortfolio: input.hasPortfolio,
          nonclinicalScope: input.nonclinicalScope,
          practiceRows,
          listed,
        })
  return {
    tree,
    catalog,
    practiceBySlug,
    groupBySlug,
    viewIsPractice,
  }
}

async function includedPracticeIds(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<number[]> {
  const listed = await practicesToList(dataSource, orgIds)
  return orgIds.filter((id) => listed.has(id))
}

async function practicesToList(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Set<number>> {
  if (orgIds.length === 0) return new Set()
  const active = await dataSource.getRepository(Location).find({
    where: { orgId: In([...orgIds]), deactivatedAt: IsNull() },
    select: ['orgId'],
  })
  const stored = await dataSource.query<Array<{ orgId: unknown }>>(
    `SELECT DISTINCT org_id AS orgId
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE org_id IN (?)`,
    [[...orgIds]],
  )
  const ids = new Set(active.map((row) => row.orgId))
  for (const row of stored) {
    const id = Number(row.orgId)
    if (Number.isInteger(id)) ids.add(id)
  }
  return ids
}

export async function resolveKpiHistoryScope(
  dataSource: DataSource,
  membership: KpiHistoryMembership,
  input: {
    kind?: KpiScopeKind
    slug?: string
    hasPortfolio: boolean
    nonclinicalScope: NonclinicalScope
    effectiveOrgId: number
  },
): Promise<KpiScopeHit | KpiScopeFailure> {
  if (membership.tree.orgIds.length === 0) return { ok: false, code: 'not_found' }
  if (!membership.viewIsPractice && !input.hasPortfolio) return { ok: false, code: 'not_found' }
  const kind =
    input.kind ??
    (input.nonclinicalScope.kind !== 'unrestricted'
      ? 'grantedLocations'
      : membership.viewIsPractice
        ? 'practice'
        : 'organization')
  const unitScoped = input.nonclinicalScope.kind !== 'unrestricted'
  if (
    unitScoped &&
    (kind === 'practice' ||
      kind === 'practiceGroup' ||
      kind === 'organization' ||
      kind === 'unattributed')
  ) {
    return { ok: false, code: 'out_of_unit' }
  }
  if (kind === 'organization') {
    return organizationScope(dataSource, membership, input.slug, input.effectiveOrgId)
  }
  if (kind === 'practiceGroup') return groupScope(dataSource, membership, input.slug)
  if (kind === 'practice') return practiceScope(dataSource, membership, input)
  if (kind === 'grantedLocations') return grantedScope(input.nonclinicalScope, membership)
  if (kind === 'unattributed') return unattributedScope(membership, input.effectiveOrgId)
  if (kind === 'location') return locationScope(dataSource, membership, input)
  return unitScope(dataSource, membership, input)
}

async function organizationScope(
  dataSource: DataSource,
  membership: KpiHistoryMembership,
  slug: string | undefined,
  effectiveOrgId: number,
): Promise<KpiScopeHit | KpiScopeFailure> {
  const org = await dataSource.getRepository(Org).findOne({
    where: { id: effectiveOrgId, deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name'],
  })
  const resolved = resolveSharedRollupScope({
    kind: 'organization',
    slug,
    effectiveOrg: org,
    practiceIds: membership.tree.orgIds,
    parentByPracticeId: membership.tree.parentByPracticeId,
  })
  if (!resolved.ok) return resolved
  const practiceIds = await includedPracticeIds(dataSource, resolved.practiceIds)
  if (practiceIds.length === 0) return { ok: false, code: 'not_found' }
  return {
    ok: true,
    kind: 'organization',
    slug: resolved.slug,
    label: resolved.label,
    practiceIds,
    locationIds: null,
    includedPracticeCount: practiceIds.length,
  }
}

async function groupScope(
  dataSource: DataSource,
  membership: KpiHistoryMembership,
  slug: string | undefined,
): Promise<KpiScopeHit | KpiScopeFailure> {
  const group = slug == null ? undefined : membership.groupBySlug.get(slug)
  const resolved = resolveSharedRollupScope({
    kind: 'practiceGroup',
    slug,
    effectiveOrg: null,
    practiceIds: membership.tree.orgIds,
    parentByPracticeId: membership.tree.parentByPracticeId,
    group: group == null || slug == null ? undefined : { id: group.id, slug, name: group.name },
  })
  if (!resolved.ok) return resolved
  const groupId = slug == null ? undefined : membership.groupBySlug.get(slug)?.id
  const descendant =
    groupId == null ? resolved.practiceIds : descendantPracticeIds(membership.tree, groupId)
  const practiceIds = await includedPracticeIds(dataSource, descendant)
  if (practiceIds.length === 0) return { ok: false, code: 'not_found' }
  return {
    ok: true,
    kind: 'practiceGroup',
    slug: resolved.slug,
    label: resolved.label,
    practiceIds,
    locationIds: null,
    includedPracticeCount: practiceIds.length,
  }
}

async function practiceScope(
  dataSource: DataSource,
  membership: KpiHistoryMembership,
  input: { slug?: string; effectiveOrgId: number },
): Promise<KpiScopeHit | KpiScopeFailure> {
  const slug =
    input.slug ??
    [...membership.practiceBySlug.entries()].find(([, row]) => row.id === input.effectiveOrgId)?.[0]
  if (slug == null) return { ok: false, code: 'bad_request' }
  const practice = membership.practiceBySlug.get(slug)
  if (practice == null || !membership.tree.orgIds.includes(practice.id)) {
    return { ok: false, code: 'not_found' }
  }
  const listed = await practicesToList(dataSource, [practice.id])
  if (!listed.has(practice.id)) return { ok: false, code: 'not_found' }
  return {
    ok: true,
    kind: 'practice',
    slug,
    label: practice.name,
    practiceIds: [practice.id],
    locationIds: null,
  }
}

function grantedScope(
  scope: NonclinicalScope,
  membership: KpiHistoryMembership,
): KpiScopeHit | KpiScopeFailure {
  const ids = inScopeLocationIds(scope)
  if (ids == null || ids.length === 0) return { ok: false, code: 'out_of_unit' }
  const practice = [...membership.practiceBySlug.values()].find((row) =>
    membership.tree.orgIds.includes(row.id),
  )
  return {
    ok: true,
    kind: 'grantedLocations',
    slug: null,
    label: 'Your locations',
    practiceIds: practice == null ? [] : [practice.id],
    locationIds: ids,
  }
}

function unattributedScope(
  membership: KpiHistoryMembership,
  effectiveOrgId: number,
): KpiScopeHit | KpiScopeFailure {
  if (!membership.viewIsPractice || !membership.tree.orgIds.includes(effectiveOrgId)) {
    return { ok: false, code: 'not_found' }
  }
  return {
    ok: true,
    kind: 'unattributed',
    slug: null,
    label: 'Unattributed',
    practiceIds: [effectiveOrgId],
    locationIds: [0],
  }
}

async function locationScope(
  dataSource: DataSource,
  membership: KpiHistoryMembership,
  input: { slug?: string; nonclinicalScope: NonclinicalScope },
): Promise<KpiScopeHit | KpiScopeFailure> {
  if (input.slug == null) return { ok: false, code: 'bad_request' }
  const location = await dataSource.getRepository(Location).findOne({
    where: { slug: input.slug, orgId: In(membership.tree.orgIds) },
    select: ['id', 'name', 'orgId'],
  })
  if (location == null) return { ok: false, code: 'not_found' }
  const granted = inScopeLocationIds(input.nonclinicalScope)
  if (granted != null && !granted.includes(location.id)) return { ok: false, code: 'out_of_unit' }
  return {
    ok: true,
    kind: 'location',
    slug: input.slug,
    label: location.name,
    practiceIds: [location.orgId],
    locationIds: [location.id],
  }
}

async function unitScope(
  dataSource: DataSource,
  membership: KpiHistoryMembership,
  input: { slug?: string; nonclinicalScope: NonclinicalScope; effectiveOrgId: number },
): Promise<KpiScopeHit | KpiScopeFailure> {
  if (input.slug == null) return { ok: false, code: 'bad_request' }
  const unit = await findOperatingUnitInRollup(dataSource, {
    slug: input.slug,
    practiceOrgIds: membership.tree.orgIds,
    effectiveOrgId: input.effectiveOrgId,
    groupOwnedFallback: false,
  })
  if (unit == null) return { ok: false, code: 'not_found' }
  const expanded = await expandOperatingUnitToLocationIds(dataSource, unit.id, {
    includeDeactivatedLocations: true,
  })
  const granted = inScopeLocationIds(input.nonclinicalScope)
  const locationIds = expanded.filter((id) => granted == null || granted.includes(id))
  if (locationIds.length === 0) return { ok: false, code: 'out_of_unit' }
  return {
    ok: true,
    kind: 'operatingUnit',
    slug: input.slug,
    label: unit.name,
    practiceIds: [unit.orgId],
    locationIds,
  }
}
