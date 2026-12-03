import { In, type DataSource } from 'typeorm'
import { EquipmentLocation } from '../../entities/EquipmentLocation'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import { OpsLicenseLocation } from '../../entities/OpsLicenseLocation'
import { UserLocation } from '../../entities/UserLocation'
import { VendorContract } from '../../entities/VendorContract'
import { VendorContractLocation } from '../../entities/VendorContractLocation'
import type { NonclinicalScope } from './resolveNonclinicalScope'
import {
  locationInNonclinicalScope,
  rowVisibleByLocationAndCoverage,
} from './resolveNonclinicalScope'

export async function loadLocationIdsByEquipmentIds(
  dataSource: DataSource,
  equipmentIds: readonly number[],
): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>()
  if (equipmentIds.length === 0) return map
  const rows = await dataSource.getRepository(EquipmentLocation).find({
    where: { equipmentId: In([...equipmentIds]) },
  })
  for (const row of rows) {
    const list = map.get(row.equipmentId) ?? []
    list.push(row.locationId)
    map.set(row.equipmentId, list)
  }
  return map
}

export function equipmentVisibleInNonclinicalScope(
  scope: NonclinicalScope,
  locationIds: readonly number[],
): boolean {
  if (scope.kind === 'unrestricted') return true
  if (scope.kind === 'none') return false
  if (locationIds.length === 0) return false
  return locationIds.some((id) => locationInNonclinicalScope(scope, id))
}

export async function loadAppliesToLocationIds(
  dataSource: DataSource,
  kind: 'contract' | 'license',
  ids: readonly number[],
): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>()
  if (ids.length === 0) return map
  if (kind === 'contract') {
    const rows = await dataSource.getRepository(VendorContractLocation).find({
      where: { vendorContractId: In([...ids]) },
    })
    for (const row of rows) {
      const list = map.get(row.vendorContractId) ?? []
      list.push(row.locationId)
      map.set(row.vendorContractId, list)
    }
    return map
  }
  const rows = await dataSource.getRepository(OpsLicenseLocation).find({
    where: { opsLicenseId: In([...ids]) },
  })
  for (const row of rows) {
    const list = map.get(row.opsLicenseId) ?? []
    list.push(row.locationId)
    map.set(row.opsLicenseId, list)
  }
  return map
}

export async function hostVisibleInNonclinicalScope(
  dataSource: DataSource,
  scope: NonclinicalScope,
  hostType: string,
  hostId: number,
  hostOrgId?: number,
): Promise<boolean> {
  if (scope.kind === 'unrestricted') return true
  if (scope.kind === 'none') return false
  if (hostType === 'org') return false
  if (hostType === 'vendor') return true
  if (hostType === 'location') return locationInNonclinicalScope(scope, hostId)
  if (hostType === 'equipment') {
    const locMap = await loadLocationIdsByEquipmentIds(dataSource, [hostId])
    return equipmentVisibleInNonclinicalScope(scope, locMap.get(hostId) ?? [])
  }
  if (hostType === 'vendor_contract') {
    const row = await dataSource.getRepository(VendorContract).findOne({ where: { id: hostId } })
    if (row == null) return false
    const applies = await loadAppliesToLocationIds(dataSource, 'contract', [hostId])
    return rowVisibleByLocationAndCoverage(scope, row.locationId, applies.get(hostId) ?? [])
  }
  if (hostType === 'ops_license') {
    const row = await dataSource.getRepository(OpsLicense).findOne({ where: { id: hostId } })
    if (row == null) return false
    const applies = await loadAppliesToLocationIds(dataSource, 'license', [hostId])
    return rowVisibleByLocationAndCoverage(scope, row.locationId, applies.get(hostId) ?? [])
  }
  if (hostType === 'staff') {
    if (hostOrgId == null) return false
    const locIds = [...scope.locationIds]
    if (locIds.length === 0) return false
    const hit = await dataSource
      .getRepository(UserLocation)
      .createQueryBuilder('ul')
      .innerJoin(Location, 'l', 'l.id = ul.locationId')
      .where('ul.userId = :userId', { userId: hostId })
      .andWhere('l.orgId = :orgId', { orgId: hostOrgId })
      .andWhere('l.deactivatedAt IS NULL')
      .andWhere('ul.locationId IN (:...locIds)', { locIds })
      .getCount()
    return hit > 0
  }
  return false
}
