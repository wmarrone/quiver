import { EHR_SYSTEM_BY_KEY } from '@quiver/types'
import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../../entities/Location'
import { LocationEhrLink } from '../../../entities/LocationEhrLink'
import { Org } from '../../../entities/Org'
import { OrgEhrConnection } from '../../../entities/OrgEhrConnection'
import { CrossOrgAccessResolver } from '../../authz/CrossOrgAccessResolver'
import {
  classifySunoSidecarClinicLinks,
  normalizeClinicLastSync,
  type SunoSidecarClinicDecision,
  type SunoSidecarClinicLink,
} from './classifyClinicLinks'

export type SunoSidecarClinicActor = {
  homeOrgId: number
  isAdmin: boolean
  isPlatformAdmin: boolean
}

export async function resolveSunoSidecarClinic(
  dataSource: DataSource,
  actor: SunoSidecarClinicActor,
  ehrClinicId: string,
): Promise<SunoSidecarClinicDecision> {
  const suno = EHR_SYSTEM_BY_KEY.get('suno')
  if (suno == null) return { kind: 'not_linked' }
  const rows = await dataSource.getRepository(LocationEhrLink).find({
    where: { ehrSystem: suno.code, ehrId: ehrClinicId, deactivatedAt: IsNull() },
  })
  if (rows.length === 0) return { kind: 'not_linked' }

  const orgIds = [...new Set(rows.map((row) => row.orgId))]
  const locationIds = [...new Set(rows.map((row) => row.locationId))]
  const orgs = await dataSource.getRepository(Org).find({
    where: { id: In(orgIds), deactivatedAt: IsNull() },
  })
  const locations = await dataSource.getRepository(Location).find({
    where: { id: In(locationIds), deactivatedAt: IsNull() },
  })
  const orgById = new Map(orgs.map((org) => [org.id, org]))
  const locationById = new Map(locations.map((location) => [location.id, location]))
  const resolver = new CrossOrgAccessResolver(dataSource)
  const access = new Map<number, boolean>()
  for (const orgId of orgIds) {
    if (!orgById.has(orgId)) continue
    access.set(
      orgId,
      await resolver.canAccessOrg(actor.homeOrgId, orgId, {
        isAdmin: actor.isAdmin,
        isPlatformAdmin: actor.isPlatformAdmin,
      }),
    )
  }

  const accessibleOrgIds = orgIds.filter((orgId) => access.get(orgId) === true)
  const syncByOrgId = new Map<
    number,
    { lastSyncAt: Date | null; lastSyncStatus: string | null }
  >()
  if (accessibleOrgIds.length > 0) {
    const connections = await dataSource.getRepository(OrgEhrConnection).find({
      select: { orgId: true, lastSyncAt: true, lastSyncStatus: true },
      where: { orgId: In(accessibleOrgIds) },
    })
    for (const conn of connections) {
      syncByOrgId.set(conn.orgId, conn)
    }
  }

  const links: SunoSidecarClinicLink[] = []
  for (const row of rows) {
    const org = orgById.get(row.orgId)
    const location = locationById.get(row.locationId)
    if (org == null || location == null) continue
    const accessible = access.get(org.id) === true
    const sync = accessible
      ? normalizeClinicLastSync(syncByOrgId.get(org.id))
      : { lastSyncAt: null, lastSyncStatus: null }
    links.push({
      orgId: org.id,
      orgSlug: org.slug,
      orgName: org.name,
      locationSlug: location.slug,
      locationName: location.name,
      lastSyncAt: sync.lastSyncAt,
      lastSyncStatus: sync.lastSyncStatus,
      accessible,
    })
  }
  return classifySunoSidecarClinicLinks(links)
}
