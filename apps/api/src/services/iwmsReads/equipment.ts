import type { DataSource, EntityManager } from 'typeorm'
import { In } from 'typeorm'
import type {
  AudiologyEquipmentTypeKey,
  BusinessEquipmentTypeKey,
  EquipmentCategoryKey,
  EquipmentConditionKey,
  EquipmentResponse,
} from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE,
  BUSINESS_EQUIPMENT_TYPE_BY_CODE,
  EQUIPMENT_CATEGORY_BY_CODE,
  EQUIPMENT_CATEGORY_BY_KEY,
  EQUIPMENT_CONDITION_BY_CODE,
} from '@quiver/types'
import { Equipment } from '../../entities/Equipment'
import { storedBoolean } from './storedBoolean'
import { EquipmentLocation } from '../../entities/EquipmentLocation'
import { Location } from '../../entities/Location'
import { User } from '../../entities/User'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { slugParamResult } from '../../util/resourceSlug'
import {
  equipmentVisibleInNonclinicalScope,
  loadLocationIdsByEquipmentIds,
} from '../authz/nonclinicalHostScope'
import {
  nonclinicalAccessProblem,
  outOfUnitScopeNotFoundProblem,
} from '../authz/resolveNonclinicalScope'
import { loadOrgOwnerLabels } from '../operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../operational/readableOpsScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListEquipmentQuery = { includeDeactivated: boolean; category: unknown }
export type GetEquipmentQuery = { slug: string | string[] | undefined; includeDeactivated: boolean }

export function categoryKey(code: number): EquipmentCategoryKey {
  const def = EQUIPMENT_CATEGORY_BY_CODE.get(code)
  if (def == null) {
    throw new Error(`Unknown equipment category code ${code}`)
  }
  return def.key as EquipmentCategoryKey
}

export function equipmentTypeKey(
  category: EquipmentCategoryKey,
  code: number,
): AudiologyEquipmentTypeKey | BusinessEquipmentTypeKey {
  if (category === 'audiology') {
    const def = AUDIOLOGY_EQUIPMENT_TYPE_BY_CODE.get(code)
    if (def == null) throw new Error(`Unknown audiology equipment type code ${code}`)
    return def.key as AudiologyEquipmentTypeKey
  }
  const def = BUSINESS_EQUIPMENT_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown business equipment type code ${code}`)
  return def.key as BusinessEquipmentTypeKey
}

function conditionKey(code: number | null): EquipmentConditionKey | null {
  if (code == null) return null
  return (EQUIPMENT_CONDITION_BY_CODE.get(code)?.key as EquipmentConditionKey | undefined) ?? null
}

export function equipmentToResponse(
  e: Equipment,
  locationSlugs: string[],
  assignedToUserSlug: string | null,
  ownerOrgSlug: string,
  ownerName: string,
): EquipmentResponse {
  const category = categoryKey(e.category)
  return {
    id: e.id,
    slug: e.slug,
    orgId: e.orgId,
    ownerOrgSlug,
    ownerName,
    category,
    equipmentType: equipmentTypeKey(category, e.equipmentType),
    make: e.make,
    model: e.model,
    serialNumber: e.serialNumber,
    purchaseCostCents: e.purchaseCostCents,
    currentValueCents: e.currentValueCents,
    purchaseDate: e.purchaseDate,
    warrantyExpiration: e.warrantyExpiration,
    condition: conditionKey(e.condition),
    isSpare: storedBoolean(e.isSpare) ?? false,
    notes: e.notes,
    calibrationDate: e.calibrationDate,
    calibrationDueDate: e.calibrationDueDate,
    assignedToUserSlug,
    locationSlugs,
    deactivatedAt: e.deactivatedAt != null ? e.deactivatedAt.toISOString() : null,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  }
}

export async function loadLocationSlugsByEquipmentIds(
  dataSource: DataSource | EntityManager,
  equipmentIds: number[],
): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (equipmentIds.length === 0) return map
  const rows = await dataSource
    .getRepository(EquipmentLocation)
    .createQueryBuilder('el')
    .innerJoin(Location, 'loc', 'loc.id = el.locationId')
    .select('el.equipmentId', 'equipmentId')
    .addSelect('loc.slug', 'slug')
    .where('el.equipmentId IN (:...ids)', { ids: equipmentIds })
    .orderBy('loc.slug', 'ASC')
    .getRawMany<{ equipmentId: number; slug: string }>()
  for (const row of rows) {
    const list = map.get(row.equipmentId) ?? []
    list.push(row.slug)
    map.set(row.equipmentId, list)
  }
  return map
}

export async function loadAssignedUserSlugs(
  dataSource: DataSource | EntityManager,
  userIds: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  if (userIds.length === 0) return map
  const users = await dataSource.getRepository(User).find({
    where: { id: In(userIds) },
    select: ['id', 'slug'],
  })
  for (const u of users) {
    map.set(u.id, u.slug)
  }
  return map
}

const notFound = () => problemResult(404, PROBLEM_TYPES.notFound, 'Equipment not found')

export async function listEquipment(
  dataSource: DataSource,
  principal: Principal,
  query: ListEquipmentQuery,
): Promise<IwmsReadResult<EquipmentResponse[]>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.equipment.manage'],
  })
  if (scopeOrgIds.length === 0) return readOk([])
  const qb = dataSource
    .getRepository(Equipment)
    .createQueryBuilder('e')
    .where('e.orgId IN (:...orgIds)', { orgIds: scopeOrgIds })
    .orderBy('e.updatedAt', 'DESC')
  if (!query.includeDeactivated) {
    qb.andWhere('e.deactivatedAt IS NULL')
  }
  if (query.category != null && query.category !== '') {
    const cat = EQUIPMENT_CATEGORY_BY_KEY.get(String(query.category))
    if (cat != null) {
      qb.andWhere('e.category = :cat', { cat: cat.code })
    }
  }
  const rows = await qb.getMany()
  const ids = rows.map((r) => r.id)
  const locIdMap = await loadLocationIdsByEquipmentIds(dataSource, ids)
  const visible = rows.filter((e) =>
    equipmentVisibleInNonclinicalScope(principal.nonclinicalScope, locIdMap.get(e.id) ?? []),
  )
  const visibleIds = visible.map((r) => r.id)
  const locMap = await loadLocationSlugsByEquipmentIds(dataSource, visibleIds)
  const ownerLabels = await loadOrgOwnerLabels(
    dataSource,
    visible.map((r) => r.orgId),
  )
  const userIds = visible.map((r) => r.assignedToUserId).filter((id): id is number => id != null)
  const userMap = await loadAssignedUserSlugs(dataSource, userIds)
  return readOk(
    visible.map((e) => {
      const owner = ownerLabels.get(e.orgId)
      return equipmentToResponse(
        e,
        locMap.get(e.id) ?? [],
        e.assignedToUserId != null ? (userMap.get(e.assignedToUserId) ?? null) : null,
        owner?.slug ?? '',
        owner?.name ?? '',
      )
    }),
  )
}

export async function getEquipment(
  dataSource: DataSource,
  principal: Principal,
  query: GetEquipmentQuery,
): Promise<IwmsReadResult<EquipmentResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const slug = slugParamResult(query.slug, 'Equipment', 'format-or-missing')
  if (slug.kind === 'problem') return slug
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: ['operational.equipment.manage'],
  })
  if (scopeOrgIds.length === 0) return notFound()
  const e = await dataSource.getRepository(Equipment).findOne({
    where: { slug: slug.slug, orgId: In(scopeOrgIds) },
  })
  if (e == null) return notFound()
  if (!query.includeDeactivated && e.deactivatedAt != null) return notFound()
  const locIds = (await loadLocationIdsByEquipmentIds(dataSource, [e.id])).get(e.id) ?? []
  if (!equipmentVisibleInNonclinicalScope(principal.nonclinicalScope, locIds)) {
    return outOfUnitScopeNotFoundProblem('Equipment not found')
  }
  const locMap = await loadLocationSlugsByEquipmentIds(dataSource, [e.id])
  const ownerLabels = await loadOrgOwnerLabels(dataSource, [e.orgId])
  const owner = ownerLabels.get(e.orgId)
  const userMap = await loadAssignedUserSlugs(
    dataSource,
    e.assignedToUserId != null ? [e.assignedToUserId] : [],
  )
  return readOk(
    equipmentToResponse(
      e,
      locMap.get(e.id) ?? [],
      e.assignedToUserId != null ? (userMap.get(e.assignedToUserId) ?? null) : null,
      owner?.slug ?? '',
      owner?.name ?? '',
    ),
  )
}
