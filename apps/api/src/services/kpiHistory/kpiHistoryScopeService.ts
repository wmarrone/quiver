import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import type { NonclinicalScope } from '../authz/resolveNonclinicalScope'
import { inScopeLocationIds } from '../authz/resolveNonclinicalScope'
import {
  findOperatingUnitInRollup,
  resolveSharedRollupScope,
} from '../financial/financialDashboardScope'
import { expandOperatingUnitToLocationIds } from '../operational/expandOperatingUnit'
import { VcpOrgRollupService, type AuthorizedFinancialTree } from '../vcp/vcpOrgRollupService'

export type KpiScopeKind =
  | 'location'
  | 'operatingUnit'
  | 'practice'
  | 'practiceGroup'
  | 'organization'
  | 'unattributed'
  | 'grantedLocations'

export type KpiScopeOption = {
  kind: KpiScopeKind
  slug: string | null
  label: string
  inactive: boolean
}

export type KpiScopeFailure = {
  ok: false
  code: 'not_found' | 'bad_request' | 'out_of_unit'
}

export type KpiScopeHit = {
  ok: true
  kind: KpiScopeKind
  slug: string | null
  label: string
  practiceIds: number[]
  /** Null means the practice slice (location -1) for each practice. */
  locationIds: number[] | null
  includedPracticeCount?: number
}

export type KpiHistoryMembership = {
  tree: AuthorizedFinancialTree
  options: KpiScopeOption[]
  defaultScope: { kind: KpiScopeKind; slug: string | null } | null
  practiceBySlug: Map<string, { id: number; name: string; inactive: boolean }>
  groupBySlug: Map<string, { id: number; name: string }>
  viewIsPractice: boolean
}

const KIND_ORDER: KpiScopeKind[] = [
  'organization',
  'practiceGroup',
  'practice',
  'operatingUnit',
  'location',
  'unattributed',
  'grantedLocations',
]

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
    rollup?: VcpOrgRollupService
  },
): Promise<KpiHistoryMembership> {
  const rollup = input.rollup ?? new VcpOrgRollupService(dataSource)
  const tree = await rollup.financialTreeForViewer(input.homeOrgId, input.effectiveOrgId, {
    operatorGrant: input.operatorGrant === true,
  })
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
  const options = await scopeOptions(dataSource, {
    tree,
    practiceRows,
    groupRows,
    hasPortfolio: input.hasPortfolio,
    viewIsPractice,
    nonclinicalScope: input.nonclinicalScope,
    effectiveOrgId: input.effectiveOrgId,
  })
  return {
    tree,
    options: options.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)),
    defaultScope: defaultScope(options, input, viewIsPractice),
    practiceBySlug,
    groupBySlug,
    viewIsPractice,
  }
}

function defaultScope(
  options: KpiScopeOption[],
  input: { hasPortfolio: boolean; nonclinicalScope: NonclinicalScope },
  viewIsPractice: boolean,
): { kind: KpiScopeKind; slug: string | null } | null {
  if (input.nonclinicalScope.kind !== 'unrestricted') {
    const granted = options.find((row) => row.kind === 'grantedLocations')
    return granted == null ? null : { kind: 'grantedLocations', slug: null }
  }
  if (viewIsPractice) {
    const practice = options.find((row) => row.kind === 'practice')
    return practice == null ? null : { kind: 'practice', slug: practice.slug }
  }
  if (!input.hasPortfolio) return null
  const organization = options.find((row) => row.kind === 'organization')
  return organization == null ? null : { kind: 'organization', slug: organization.slug }
}

async function scopeOptions(
  dataSource: DataSource,
  input: {
    tree: AuthorizedFinancialTree
    practiceRows: Array<{ id: number; slug: string; name: string; deactivatedAt: Date | null }>
    groupRows: Array<{ id: number; slug: string; name: string }>
    hasPortfolio: boolean
    viewIsPractice: boolean
    nonclinicalScope: NonclinicalScope
    effectiveOrgId: number
  },
): Promise<KpiScopeOption[]> {
  if (input.tree.orgIds.length === 0) return []
  const options: KpiScopeOption[] = []
  const view = await dataSource.getRepository(Org).findOne({
    where: { id: input.effectiveOrgId, deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name'],
  })
  const listed = await practicesToList(dataSource, input.tree.orgIds)
  if (input.hasPortfolio && view != null && listed.size > 0) {
    options.push({ kind: 'organization', slug: view.slug, label: view.name, inactive: false })
    for (const group of input.groupRows) {
      const members = input.tree.orgIds.filter(
        (id) => input.tree.parentByPracticeId.get(id) === group.id && listed.has(id),
      )
      if (members.length === 0) continue
      options.push({ kind: 'practiceGroup', slug: group.slug, label: group.name, inactive: false })
    }
  }
  const granted = inScopeLocationIds(input.nonclinicalScope)
  for (const practice of input.practiceRows) {
    if (!listed.has(practice.id)) continue
    if (!input.viewIsPractice && !input.hasPortfolio) continue
    if (input.nonclinicalScope.kind !== 'unrestricted' && practice.id !== input.effectiveOrgId) {
      continue
    }
    options.push({
      kind: 'practice',
      slug: practice.slug,
      label: practice.name,
      inactive: practice.deactivatedAt != null,
    })
  }
  if (input.viewIsPractice || input.hasPortfolio) {
    options.push(
      ...(await locationOptions(dataSource, input.tree.orgIds, granted, input.viewIsPractice)),
    )
  }
  if (granted != null && input.viewIsPractice) {
    options.push({ kind: 'grantedLocations', slug: null, label: 'Your locations', inactive: false })
  }
  return options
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

async function locationOptions(
  dataSource: DataSource,
  orgIds: readonly number[],
  granted: number[] | null,
  viewIsPractice: boolean,
): Promise<KpiScopeOption[]> {
  const locations = await dataSource.getRepository(Location).find({
    where: { orgId: In([...orgIds]) },
    select: ['id', 'slug', 'name', 'orgId', 'deactivatedAt'],
  })
  const visible = locations.filter((row) => granted == null || granted.includes(row.id))
  const storedIds = await storedLocationIds(dataSource, orgIds)
  const units = await dataSource.getRepository(OperatingUnit).find({
    where: { orgId: In([...orgIds]), deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name', 'orgId'],
  })
  const options: KpiScopeOption[] = []
  for (const unit of units) {
    const memberIds = await expandOperatingUnitToLocationIds(dataSource, unit.id)
    const activeMembers = visible.filter(
      (row) => row.deactivatedAt == null && memberIds.includes(row.id),
    )
    if (activeMembers.length === 0) continue
    options.push({ kind: 'operatingUnit', slug: unit.slug, label: unit.name, inactive: false })
  }
  for (const location of visible) {
    if (location.slug == null) continue
    if (location.deactivatedAt != null && !storedIds.has(location.id)) continue
    options.push({
      kind: 'location',
      slug: location.slug,
      label: location.name,
      inactive: location.deactivatedAt != null,
    })
  }
  if (granted == null && viewIsPractice) {
    options.push({ kind: 'unattributed', slug: null, label: 'Unattributed', inactive: false })
  }
  return options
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
  const practiceIds = await includedPracticeIds(dataSource, resolved.practiceIds)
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
