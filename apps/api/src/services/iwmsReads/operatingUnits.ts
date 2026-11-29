import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import type { OperatingUnitKind, OperatingUnitResponse } from '@quiver/types'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import {
  nonclinicalAccessProblem,
  operatingUnitInNonclinicalScope,
  outOfUnitScopeNotFoundProblem,
} from '../authz/resolveNonclinicalScope'
import { loadGroupUnitMembersFor } from '../operational/expandOperatingUnit'
import { loadOrgOwnerLabels } from '../operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListOperatingUnitsQuery = { includeDeactivated: boolean }
export type GetOperatingUnitQuery = {
  slug: string | string[] | undefined
  includeDeactivated: boolean
}

function baseOperatingUnitResponse(
  row: OperatingUnit,
  ownerOrgSlug: string,
  ownerName: string,
  ownerEhrSystem: number | null,
  ownerEhrPracticeId: string | null,
  kind: OperatingUnitKind,
): OperatingUnitResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    ownerEhrSystem,
    ownerEhrPracticeId,
    name: row.name,
    code: row.code,
    kind,
    memberLeafUnits: [],
    memberLocations: [],
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function operatingUnitsToResponses(
  dataSource: DataSource,
  rows: OperatingUnit[],
): Promise<OperatingUnitResponse[]> {
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    rows.map((r) => r.orgId),
  )
  const ownerOrgs =
    rows.length === 0
      ? []
      : await dataSource.getRepository(Org).find({
          where: { id: In([...new Set(rows.map((r) => r.orgId))]) },
          select: ['id', 'isPracticeGroup'],
        })
  const groupByOrg = new Map(ownerOrgs.map((o) => [o.id, o.isPracticeGroup === true]))
  const groupUnitIds = rows.filter((r) => groupByOrg.get(r.orgId) === true).map((r) => r.id)
  const membersByUnit = await loadGroupUnitMembersFor(dataSource, groupUnitIds)
  const memberOrgIds = [...membersByUnit.values()].flatMap((m) => [
    ...m.leafUnits.map((u) => u.orgId),
    ...m.locations.map((l) => l.orgId),
  ])
  const memberLabels = await loadOrgOwnerLabels(dataSource, memberOrgIds)
  const out: OperatingUnitResponse[] = []
  for (const row of rows) {
    const owner = ownerLabels.get(row.orgId)
    const kind: OperatingUnitKind = groupByOrg.get(row.orgId) === true ? 'group' : 'leaf'
    const base = baseOperatingUnitResponse(
      row,
      owner?.slug ?? '',
      owner?.name ?? '',
      owner?.ehrSystem ?? null,
      owner?.ehrPracticeId ?? null,
      kind,
    )
    if (kind === 'group') {
      const members = membersByUnit.get(row.id) ?? { leafUnits: [], locations: [] }
      base.memberLeafUnits = members.leafUnits.map((u) => {
        const o = memberLabels.get(u.orgId)
        return {
          slug: u.slug,
          name: u.name,
          ownerOrgSlug: o?.slug ?? '',
          ownerName: o?.name ?? '',
        }
      })
      base.memberLocations = members.locations.map((l) => {
        const o = memberLabels.get(l.orgId)
        return {
          slug: l.slug,
          name: l.name,
          ownerOrgSlug: o?.slug ?? '',
          ownerName: o?.name ?? '',
        }
      })
    }
    out.push(base)
  }
  return out
}

const notFound = () =>
  problemResult(404, PROBLEM_TYPES.notFound, 'Not found', 'Operating unit not found')

export async function listOperatingUnits(
  dataSource: DataSource,
  principal: Principal,
  query: ListOperatingUnitsQuery,
): Promise<IwmsReadResult<OperatingUnitResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: [
      'org-admin.locations.manage',
      'operational.facilities.manage',
      'operational.equipment.manage',
    ],
  })
  if (scopeOrgIds.length === 0) return readOk([])
  const qb = dataSource
    .getRepository(OperatingUnit)
    .createQueryBuilder('ou')
    .where('ou.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
    .orderBy('ou.name', 'ASC')
  if (principal.nonclinicalScope.kind === 'units') {
    const unitIds = principal.nonclinicalScope.operatingUnitIds
    if (unitIds.length === 0) return readOk([])
    qb.andWhere('ou.id IN (:...unitIds)', { unitIds })
  }
  if (!query.includeDeactivated) {
    qb.andWhere('ou.deactivatedAt IS NULL')
  }
  const rows = await qb.getMany()
  return readOk(await operatingUnitsToResponses(dataSource, rows))
}

export async function getOperatingUnit(
  dataSource: DataSource,
  principal: Principal,
  query: GetOperatingUnitQuery,
): Promise<IwmsReadResult<OperatingUnitResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Operating unit', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: [
      'org-admin.locations.manage',
      'operational.facilities.manage',
      'operational.equipment.manage',
    ],
  })
  if (scopeOrgIds.length === 0) return notFound()
  const row = await dataSource.getRepository(OperatingUnit).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (row == null) return notFound()
  if (!query.includeDeactivated && row.deactivatedAt != null) return notFound()
  if (!operatingUnitInNonclinicalScope(principal.nonclinicalScope, row.id)) {
    return outOfUnitScopeNotFoundProblem('Operating unit not found')
  }
  const [mapped] = await operatingUnitsToResponses(dataSource, [row])
  return readOk(mapped)
}
