import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import type { LocationTagResponse } from '@quiver/types'
import { LocationTag } from '../../entities/LocationTag'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import { nonclinicalAccessProblem } from '../authz/resolveNonclinicalScope'
import { loadOrgOwnerLabels } from '../operational/opsScopeWriteTarget'
import { resolveOpsScopeOrgIds } from '../operational/resolveOpsScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListLocationTagsQuery = { includeDeactivated: boolean }
export type GetLocationTagQuery = {
  slug: string | string[] | undefined
  includeDeactivated: boolean
}

export function locationTagToResponse(
  row: LocationTag,
  ownerOrgSlug: string,
  ownerName: string,
  ownerEhrSystem: number | null,
  ownerEhrPracticeId: string | null,
): LocationTagResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    ownerOrgSlug,
    ownerName,
    ownerEhrSystem,
    ownerEhrPracticeId,
    name: row.name,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

const notFound = () =>
  problemResult(404, PROBLEM_TYPES.notFound, 'Not found', 'Location tag not found')

export async function listLocationTags(
  dataSource: DataSource,
  principal: Principal,
  query: ListLocationTagsQuery,
): Promise<IwmsReadResult<LocationTagResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, principal.effectiveOrgId)
  const qb = dataSource
    .getRepository(LocationTag)
    .createQueryBuilder('t')
    .where('t.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
    .orderBy('t.name', 'ASC')
  if (!query.includeDeactivated) {
    qb.andWhere('t.deactivatedAt IS NULL')
  }
  const rows = await qb.getMany()
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    rows.map((r) => r.orgId),
  )
  return readOk(
    rows.map((row) => {
      const owner = ownerLabels.get(row.orgId)
      return locationTagToResponse(
        row,
        owner?.slug ?? '',
        owner?.name ?? '',
        owner?.ehrSystem ?? null,
        owner?.ehrPracticeId ?? null,
      )
    }),
  )
}

export async function getLocationTag(
  dataSource: DataSource,
  principal: Principal,
  query: GetLocationTagQuery,
): Promise<IwmsReadResult<LocationTagResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Location tag', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, principal.effectiveOrgId)
  const row = await dataSource.getRepository(LocationTag).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (row == null) return notFound()
  if (!query.includeDeactivated && row.deactivatedAt != null) return notFound()
  const ownerLabels = await loadOrgOwnerLabels(dataSource, [row.orgId])
  const owner = ownerLabels.get(row.orgId)
  return readOk(
    locationTagToResponse(
      row,
      owner?.slug ?? '',
      owner?.name ?? '',
      owner?.ehrSystem ?? null,
      owner?.ehrPracticeId ?? null,
    ),
  )
}
