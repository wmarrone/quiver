import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { expandOperatingUnitToLocationIds } from '../operational/expandOperatingUnit'
import type { KpiScopeHit } from './kpiHistoryScopeService'

/**
 * Flat children for one scope. The pooled scope itself is not in the list.
 * A practice with no active operating unit has no unit row.
 */
export async function listKpiHistoryBreakdown(
  dataSource: DataSource,
  scope: KpiScopeHit,
): Promise<KpiScopeHit[] | null> {
  if (scope.kind === 'practiceGroup' || scope.kind === 'organization') {
    return practiceChildren(dataSource, scope.practiceIds)
  }
  if (scope.kind === 'practice') {
    const orgId = scope.practiceIds[0]
    return orgId == null ? [] : practiceParts(dataSource, orgId)
  }
  if (scope.kind === 'grantedLocations') return grantedParts(dataSource, scope)
  return null
}

async function practiceChildren(
  dataSource: DataSource,
  practiceIds: readonly number[],
): Promise<KpiScopeHit[]> {
  if (practiceIds.length === 0) return []
  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In([...practiceIds]) },
    select: ['id', 'slug', 'name'],
  })
  const byId = new Map(orgs.map((org) => [org.id, org]))
  const children: KpiScopeHit[] = []
  for (const practiceId of practiceIds) {
    const org = byId.get(practiceId)
    if (org?.slug == null) continue
    children.push({
      ok: true,
      kind: 'practice',
      slug: org.slug,
      label: org.name,
      practiceIds: [practiceId],
      locationIds: null,
    })
  }
  return children
}

async function practiceParts(dataSource: DataSource, orgId: number): Promise<KpiScopeHit[]> {
  const locations = await dataSource.getRepository(Location).find({
    where: { orgId },
    select: ['id', 'slug', 'name', 'deactivatedAt'],
  })
  const stored = await storedLocationIds(dataSource, orgId)
  const visible = locations.filter(
    (row) => row.slug != null && (row.deactivatedAt == null || stored.has(row.id)),
  )
  const units = await dataSource.getRepository(OperatingUnit).find({
    where: { orgId, deactivatedAt: IsNull() },
    select: ['id', 'slug', 'name'],
  })
  const children: KpiScopeHit[] = []
  const unitHits: KpiScopeHit[] = []
  for (const unit of units) {
    if (unit.slug == null) continue
    const memberIds = await expandOperatingUnitToLocationIds(dataSource, unit.id, {
      includeDeactivatedLocations: true,
    })
    const activeMembers = visible.filter(
      (row) => row.deactivatedAt == null && memberIds.includes(row.id),
    )
    if (activeMembers.length === 0) continue
    unitHits.push({
      ok: true,
      kind: 'operatingUnit',
      slug: unit.slug,
      label: unit.name,
      practiceIds: [orgId],
      locationIds: memberIds,
    })
  }
  if (unitHits.length > 0) children.push(...unitHits)
  for (const location of visible) {
    children.push({
      ok: true,
      kind: 'location',
      slug: location.slug,
      label: location.name,
      practiceIds: [orgId],
      locationIds: [location.id],
    })
  }
  children.push({
    ok: true,
    kind: 'unattributed',
    slug: null,
    label: 'Unattributed',
    practiceIds: [orgId],
    locationIds: [0],
  })
  return children
}

async function grantedParts(dataSource: DataSource, scope: KpiScopeHit): Promise<KpiScopeHit[]> {
  const ids = (scope.locationIds ?? []).filter((id) => id > 0)
  const locations =
    ids.length === 0
      ? []
      : await dataSource.getRepository(Location).find({
          where: { id: In(ids) },
          select: ['id', 'slug', 'name', 'orgId'],
        })
  const children: KpiScopeHit[] = []
  for (const location of locations) {
    if (location.slug == null) continue
    children.push({
      ok: true,
      kind: 'location',
      slug: location.slug,
      label: location.name,
      practiceIds: [location.orgId],
      locationIds: [location.id],
    })
  }
  if (scope.locationIds?.includes(0)) {
    const practiceId = scope.practiceIds[0]
    if (practiceId != null) {
      children.push({
        ok: true,
        kind: 'unattributed',
        slug: null,
        label: 'Unattributed',
        practiceIds: [practiceId],
        locationIds: [0],
      })
    }
  }
  return children
}

async function storedLocationIds(dataSource: DataSource, orgId: number): Promise<Set<number>> {
  const rows = await dataSource.query<Array<{ locationId: unknown }>>(
    `SELECT DISTINCT location_id AS locationId
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE org_id = ? AND location_id > 0`,
    [orgId],
  )
  const ids = new Set<number>()
  for (const row of rows) {
    const id = Number(row.locationId)
    if (Number.isInteger(id)) ids.add(id)
  }
  return ids
}
